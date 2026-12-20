// controllers/listings.js

const Listing = require("../models/listing");
const Booking = require("../models/booking");
const { today, maxNights } = require("./booking");
const User = require("../models/user.js");
const Review = require("../models/review");
const ExpressError = require("../utils/ExpressError");
const { listingSchema } = require("../schema.js");
const { cloudinary } = require("../cloudConfig.js");
const amenityOptions = require("../utils/amenities");
const { parseDate, stayNights } = require("../utils/bookingDates");
const { interpretStaySearch, MAX_PROMPT_LENGTH } = require("../utils/geminiStaySearch");


const categoryKeywordMap = {
  beach: ["beach", "coast", "ocean", "sea", "waterfront", "island", "shore"],
  mountain: ["mountain", "hill", "alps", "aspen", "valley", "cabin", "peak", "heights"],
  pools: ["pool", "swim", "villa", "resort", "oasis"],
  farms: ["farm", "ranch", "barn", "countryside", "vineyard", "acres"],
  camping: ["camp", "tent", "glamping", "treehouse", "nature", "woods", "forest"],
  arctic: ["arctic", "snow", "ice", "chalet", "ski", "winter", "igloo"],
  castles: ["castle", "historic", "palace", "mansion", "manor", "château", "heritage"],
  iconic: ["city", "downtown", "loft", "apartment", "urban", "center", "tower"],
  boats: ["boat", "houseboat", "yacht", "lake", "canal", "floating", "cruise"],
  trending: ["trending", "luxury", "famous", "cottage", "haven", "retreat", "villa"]
};

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const sortOptions = {
  featured: { _id: 1 },
  "price-asc": { price: 1, _id: 1 },
  "price-desc": { price: -1, _id: 1 },
  "rating-desc": { avgRating: -1, _id: 1 },
  newest: { _id: -1 },
};
const pageSize = 12;

function parsePrice(value) {
  if (typeof value !== "string" || !/^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value.trim())) {
    return null;
  }
  const price = Number(value);
  return Number.isFinite(price) ? price : null;
}

const listingsController = {
  aiSearch: async (req, res) => {
    const prompt = typeof req.body?.prompt === "string" ? req.body.prompt.trim() : "";
    const fail = (message) => {
      req.flash("error", message);
      return res.redirect(303, "/listings#aiStaySearch");
    };
    if (!prompt || prompt.length > MAX_PROMPT_LENGTH) return fail("Enter a stay description of 1–400 characters.");
    if (!process.env.GEMINI_API_KEY?.trim()) return fail("AI search is unavailable until Gemini is configured.");

    let filters;
    try {
      filters = await interpretStaySearch(prompt, Object.keys(categoryKeywordMap));
    } catch (error) {
      console.warn("Gemini stay search failed:", error.message.startsWith("Gemini returned HTTP ") ? error.message : error.name);
      return fail("AI search is temporarily unavailable. Try again or use the listing filters below.");
    }
    const params = new URLSearchParams();
    for (const [name, value] of Object.entries(filters)) {
      if (value != null && value !== "") params.set(name, value);
    }
    if (!params.size) return fail("No search filters were found. Try adding a destination, dates, or a nightly budget.");
    req.flash("success", "Review the filters Gemini found and adjust them as needed.");
    return res.redirect(303, `/listings?${params}#browseFilters`);
  },

  index: async (req, res) => {
    const { search, category, sort, minPrice, maxPrice, checkIn, checkOut, guests, page } = req.query;
    const filters = {
      search: typeof search === "string" ? search.trim().slice(0, 120) : "",
      category: typeof category === "string" ? category.trim().toLowerCase().slice(0, 50) : "",
      sort: typeof sort === "string" && Object.hasOwn(sortOptions, sort) ? sort : "featured",
      minPrice: parsePrice(minPrice),
      maxPrice: parsePrice(maxPrice),
      checkIn: Number.isFinite(parseDate(checkIn)) ? checkIn : "",
      checkOut: Number.isFinite(parseDate(checkOut)) ? checkOut : "",
      guests: typeof guests === "string" && /^[1-9]\d*$/.test(guests) ? guests : "",
    };
    const activeCategory = filters.category || "all";
    const conditions = [];

    if (filters.search) {
      const pattern = new RegExp(escapeRegex(filters.search), "i");
      conditions.push({
        $or: ["title", "description", "location", "country", "category"].map((field) => ({
          [field]: pattern,
        })),
      });
    }
    if (activeCategory !== "all") {
      const keywords = Object.hasOwn(categoryKeywordMap, activeCategory)
        ? categoryKeywordMap[activeCategory]
        : [activeCategory];
      const pattern = new RegExp(keywords.map(escapeRegex).join("|"), "i");
      conditions.push({
        $or: [
          { category: new RegExp(escapeRegex(activeCategory), "i") },
          ...["title", "description", "location"].map((field) => ({ [field]: pattern })),
        ],
      });
    }

    const price = {};
    if (filters.minPrice !== null) price.$gte = filters.minPrice;
    if (filters.maxPrice !== null) price.$lte = filters.maxPrice;
    if (Object.keys(price).length) conditions.push({ price });
    const invalidRange = filters.minPrice !== null && filters.maxPrice !== null
      && filters.minPrice > filters.maxPrice;
    const hasDates = checkIn !== undefined && checkIn !== "" || checkOut !== undefined && checkOut !== "";
    let filterError = invalidRange ? "Minimum price must be at most the maximum price." : "";
    if (!filterError && hasDates && !stayNights(filters.checkIn, filters.checkOut).length) {
      filterError = `Choose valid check-in and checkout dates for a stay of 1–${maxNights} nights.`;
    }
    if (!filterError && guests && !["1", "2", "3", "4"].includes(filters.guests)) {
      filterError = "Wanderlust supports stays of 1 to 4 guests.";
    }
    if (!filterError && hasDates) {
      const unavailable = await Booking.distinct("listing", {
        status: "confirmed", checkIn: { $lt: filters.checkOut }, checkOut: { $gt: filters.checkIn },
      });
      if (unavailable.length) conditions.push({ _id: { $nin: unavailable } });
      conditions.push({ owner: { $type: "objectId" } });
    }
    const match = conditions.length ? { $and: conditions } : {};
    const total = filterError ? 0 : await Listing.countDocuments(match);
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const requestedPage = typeof page === "string" && /^\d+$/.test(page) ? Number(page) : 1;
    const currentPage = Math.min(Math.max(requestedPage, 1), totalPages);
    const offset = (currentPage - 1) * pageSize;

    const ratingStages = [
      {
        $lookup: {
          from: Review.collection.name,
          localField: "reviews",
          foreignField: "_id",
          as: "listingReviews",
        },
      },
      {
        $addFields: {
          avgRating: { $avg: "$listingReviews.rating" },
          reviewCount: { $size: "$listingReviews" },
        },
      },
    ];
    const pageStages = [
      { $sort: sortOptions[filters.sort] },
      { $skip: offset },
      { $limit: pageSize },
    ];
    const stages = filters.sort === "rating-desc"
      ? [...ratingStages, ...pageStages]
      : [...pageStages, ...ratingStages];
    const allListing = total ? await Listing.aggregate([
      { $match: match },
      ...stages,
      { $project: { title: 1, image: 1, location: 1, country: 1, price: 1, avgRating: 1, reviewCount: 1 } },
    ]) : [];

    const browseUrl = (overrides) => {
      const params = new URLSearchParams();
      for (const [key, value] of Object.entries({ ...filters, ...overrides })) {
        if (value === null || value === "") continue;
        if (key === "category" && value === "all") continue;
        if (key === "sort" && value === "featured") continue;
        params.set(key, value);
      }
      const query = params.toString();
      return query ? "/listings?" + query : "/listings";
    };

    const stayParams = new URLSearchParams();
    for (const name of ["checkIn", "checkOut", "guests"]) {
      if (filters[name]) stayParams.set(name, filters[name]);
    }
    res.render("listings/index.ejs", {
      allListing, filters, activeCategory, browseUrl, filterError, total, totalPages, currentPage, offset,
      stayQuery: stayParams.size ? `?${stayParams}#bookingCard` : "",
      aiSearchEnabled: Boolean(process.env.GEMINI_API_KEY?.trim()),
      bookingToday: today(),
    });
  },

  // New - Show form to create new listing
  renderNewForm: (req, res) => {
    res.render("listings/new.ejs", { amenityOptions });
  },

  // Show - Show details of one listing (optimized to single DB query)
  show: async (req, res) => {
    let { id } = req.params;
    let listing = await Listing.findById(id)
      .populate({
        path: "reviews",
        populate: {
          path: "author",
          select: "username",
        },
      })
      .populate("owner", "username email");

    if (!listing) {
      req.flash("error", "Listing does not exist");
      return res.redirect("/listings");
    }

    const reviews = listing.reviews || [];
    const reviewCount = reviews.length;
    let avgRating = 0;
    const ratingBreakdown = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };

    if (reviewCount > 0) {
      const sum = reviews.reduce((acc, r) => {
        const star = Math.round(r.rating) || 1;
        if (ratingBreakdown[star] !== undefined) {
          ratingBreakdown[star]++;
        }
        return acc + (r.rating || 0);
      }, 0);
      avgRating = (sum / reviewCount).toFixed(2);
    }

    const bookingToday = today();
    const { checkIn, checkOut, guests } = req.query;
    const hasSelectedDates = stayNights(checkIn, checkOut).length > 0;
    const bookedStays = await Booking.find({
      listing: listing._id, status: "confirmed", checkOut: { $gt: bookingToday },
    }).select("checkIn checkOut -_id").sort({ checkIn: 1 }).lean();

    res.render("listings/show.ejs", {
      listing,
      bookingToday,
      selectedCheckIn: hasSelectedDates ? checkIn : "",
      selectedCheckOut: hasSelectedDates ? checkOut : "",
      selectedGuests: ["1", "2", "3", "4"].includes(guests) ? guests : "2",
      maxNights,
      bookedStays,
      bookingToken: req.session.bookingToken,
      selectedAmenities: amenityOptions.filter(({ id }) => listing.amenities?.includes(id)),
      reviw: reviews,
      owner: listing.owner || { username: "Host" },
      avgRating,
      reviewCount,
      ratingBreakdown,
    });
  },

  // Create - Create a new listing
  create: async (req, res) => {
    let listingData = req.body;
    if (listingData.category) {
      if (typeof listingData.category === "string") {
        listingData.category = [listingData.category];
      }
    } else {
      listingData.category = ["trending"];
    }

    const listingNew = new Listing(listingData);
    if (req.file) {
      let rawUrl = req.file.path;
      // Cloudinary Auto Optimization: WebP format + smart compression
      let url = rawUrl.includes("/upload/")
        ? rawUrl.replace("/upload/", "/upload/q_auto,f_auto,w_1200/")
        : rawUrl;
      let filename = req.file.filename;
      listingNew.image = { url, filename };
    }

    listingNew.owner = req.user._id;
    await listingNew.save();
    req.flash("success", "new listing created");
    res.redirect("/listings");
  },

  // Edit - Show form to edit listing
  renderEditForm: async (req, res) => {
    let { id } = req.params;
    let listing = await Listing.findById(id);

    if (!listing) {
      req.flash("error", "listing does not exist");
      return res.redirect("/listings");
    }
    let originalImgUrl = listing.image ? listing.image.url : "";
    let modifiedImgUrl = originalImgUrl ? originalImgUrl.replace(
      "/upload",
      "/upload/ar_1:1,c_auto,g_auto,w_200/r_50:50:50:50"
    ) : "";
    res.render("listings/update.ejs", { listing, modifiedImgUrl, amenityOptions });
  },

  // Update - Update a listing
  update: async (req, res) => {
    let { id } = req.params;
    let updateListing = req.body;

    let listing = await Listing.findById(id);
    if (!listing) {
      req.flash("error", "listing does not exist");
      return res.redirect("/listings");
    }

    if (updateListing.category) {
      if (typeof updateListing.category === "string") {
        updateListing.category = [updateListing.category];
      }
    } else {
      updateListing.category = ["trending"];
    }

    if (typeof req.file != "undefined") {
      // Remove old image from Cloudinary if it exists
      if (listing.image && listing.image.filename) {
        try {
          await cloudinary.uploader.destroy(listing.image.filename);
        } catch (err) {
          console.error("Cloudinary old image deletion error:", err);
        }
      }
      let rawUrl = req.file.path;
      let url = rawUrl.includes("/upload/")
        ? rawUrl.replace("/upload/", "/upload/q_auto,f_auto,w_1200/")
        : rawUrl;
      let filename = req.file.filename;
      listing.image = { url, filename };
    }

    Object.assign(listing, updateListing);
    await listing.save();

    req.flash("success", "listing updated");
    res.redirect(`/listings/${id}`);
  },
  // Delete - Delete a listing
  delete: async (req, res) => {
    let { id } = req.params;
    let delListing = await Listing.findByIdAndDelete(id);
    if (delListing) {
      // Remove image from Cloudinary
      if (delListing.image && delListing.image.filename) {
        try {
          await cloudinary.uploader.destroy(delListing.image.filename);
        } catch (err) {
          console.error("Cloudinary image deletion error:", err);
        }
      }
      // Remove associated reviews
      if (delListing.reviews && delListing.reviews.length > 0) {
        await Review.deleteMany({ _id: { $in: delListing.reviews } });
      }
      await Booking.updateMany({
        listing: delListing._id,
        status: { $in: ["pending", "confirmed"] },
        checkOut: { $gt: today() },
      }, {
        $set: { status: "cancelled" },
        $push: { notifications: { audience: "guest", message: "The listing was removed and your booking was cancelled.", at: new Date() } },
      });
      req.flash("success", "listing deleted");
    } else {
      req.flash("error", "listing not found");
    }
    res.redirect("/listings");
  },
  
  // Validation middleware
  validateListing: (req, res, next) => {
    let result = listingSchema.validate(req.body);
    if (result.error) {
      let errMsg = result.error.details.map((el) => el.message).join(",");
      throw new ExpressError(400, errMsg);
    } else {
      if (result.value.amenities !== undefined) {
        req.body.amenities = result.value.amenities;
      }
      next();
    }
  },
};

module.exports = listingsController;
