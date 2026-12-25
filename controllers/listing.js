// controllers/listings.js

const Listing = require("../models/listing");
const Booking = require("../models/booking");
const { today, maxNights } = require("./booking");
const User = require("../models/user.js");
const Review = require("../models/review");
const ExpressError = require("../utils/ExpressError");
const { listingSchema } = require("../schema.js");
const { getPhotos, arrangePhotos, destroyPhotos } = require("../utils/listingPhotos");
const amenityOptions = require("../utils/amenities");
const { parseDate, stayNights } = require("../utils/bookingDates");
const { interpretStaySearch, MAX_PROMPT_LENGTH } = require("../utils/geminiStaySearch");
const generateGeminiJson = require("../utils/generateGeminiJson");
const { quoteStay, stayTotalExpression } = require("../utils/stayPricing");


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

async function saveListing(req, res, listing) {
  const uploads = req.files || [];
  const previous = getPhotos(listing);
  try {
    const { value, error } = listingSchema.validate(req.body);
    if (error) throw new ExpressError(400, error.message);
    const { intent, photoOrder, removePhoto, coverPhoto, revision, image, bookingToken, ...details } = value;
    if (!listing.isNew && revision !== undefined && revision !== (listing.__v ?? 0)) {
      throw new ExpressError(409, "The listing changed while you were editing. Reload it and try again.");
    }
    if ((details.minNights || 1) > (details.maxNights || 90)) {
      throw new ExpressError(400, "Minimum nights cannot exceed maximum nights.");
    }
    const photos = arrangePhotos(listing, uploads, { photoOrder, removePhoto, coverPhoto, image });
    const draft = intent === "draft";
    if (draft && !listing.isNew && listing.status !== "draft") {
      throw new ExpressError(400, "A published listing cannot be moved back to draft.");
    }
    if (!draft && !photos.length && (listing.isNew || listing.status === "draft" || previous.length)) {
      throw new ExpressError(400, "Add at least one photo before publishing.");
    }
    details.category = details.category?.length ? [].concat(details.category) : ["trending"];
    if (req.body.cleaningFee === "") details.cleaningFee = 0;
    if (req.body.latitude === "" && req.body.longitude === "") {
      details.latitude = undefined;
      details.longitude = undefined;
    }
    for (const key of ["price", "bedrooms", "beds", "bathrooms"]) {
      if (req.body[key] === "") details[key] = undefined;
    }
    const nextStatus = draft ? "draft" : listing.status === "paused" ? "paused" : "published";
    Object.assign(listing, details, { status: nextStatus, photos, image: photos[0] });
    await listing.save();
  } catch (error) {
    await destroyPhotos(uploads);
    if (error.name === "VersionError" || error.name === "DocumentNotFoundError") {
      throw new ExpressError(409, "The listing changed while you were editing. Reload it and try again.");
    }
    throw error;
  }
  const retained = new Set(getPhotos(listing).map((photo) => photo.filename));
  await destroyPhotos(previous.filter((photo) => !retained.has(photo.filename)));
  req.flash("success", listing.status === "draft" ? "Draft saved." : "Listing saved.");
  res.redirect(303, `/listings/${listing._id}${listing.status === "draft" ? "/preview" : ""}`);
}

const listingsController = {
  draftCopy: async (req, res) => {
    if (!req.session.bookingToken || req.body?.token !== req.session.bookingToken) {
      return res.status(403).json({ error: "Reload the form and try again." });
    }
    const notes = typeof req.body.notes === "string" ? req.body.notes.trim() : "";
    if (!notes || notes.length > 4000) return res.status(400).json({ error: "Enter property details before generating a draft." });
    try {
      const copy = await generateGeminiJson(
        "Write an accurate vacation listing title and description using only the property facts supplied. Do not invent amenities, room counts, surroundings, or policies. Use plain text. Keep the title under 120 characters and the description under 1500 characters.",
        notes,
        { type: "object", properties: { title: { type: "string" }, description: { type: "string" } },
          required: ["title", "description"], additionalProperties: false }
      );
      if (typeof copy?.title !== "string" || !copy.title.trim() || copy.title.length > 120
        || typeof copy.description !== "string" || !copy.description.trim() || copy.description.length > 1500) {
        throw new Error("Invalid listing copy");
      }
      return res.json({ title: copy.title.trim(), description: copy.description.trim() });
    } catch {
      return res.status(503).json({ error: "Gemini is temporarily unavailable. You can continue editing the listing." });
    }
  },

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
    if (!params.has("sort")) params.set("sort", "rating-desc");
    params.set("recommend", "1");
    req.flash("success", "Review the filters Gemini found and adjust them as needed.");
    return res.redirect(303, `/listings?${params}#browseFilters`);
  },

  index: async (req, res) => {
    const { search, category, sort, minPrice, maxPrice, minTotal, maxTotal, checkIn, checkOut, guests, page } = req.query;
    const filters = {
      search: typeof search === "string" ? search.trim().slice(0, 120) : "",
      category: typeof category === "string" ? category.trim().toLowerCase().slice(0, 50) : "",
      sort: typeof sort === "string" && Object.hasOwn(sortOptions, sort) ? sort : "featured",
      minPrice: parsePrice(minPrice),
      maxPrice: parsePrice(maxPrice),
      minTotal: parsePrice(minTotal),
      maxTotal: parsePrice(maxTotal),
      checkIn: Number.isFinite(parseDate(checkIn)) ? checkIn : "",
      checkOut: Number.isFinite(parseDate(checkOut)) ? checkOut : "",
      guests: typeof guests === "string" && /^[1-9]\d*$/.test(guests) ? guests : "",
      recommend: req.query.recommend === "1" ? "1" : "",
    };
    const activeCategory = filters.category || "all";
    const conditions = [{ status: { $nin: ["draft", "paused"] } }];
    if (filters.recommend) conditions.push({ price: { $type: "number", $gte: 0 } });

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
    const nights = stayNights(filters.checkIn, filters.checkOut).length;
    let filterError = invalidRange ? "Minimum price must be at most the maximum price." : "";
    if (!filterError && hasDates && !nights) {
      filterError = `Choose valid check-in and checkout dates for a stay of 1–${maxNights} nights.`;
    }
    if (!filterError && (filters.minTotal !== null || filters.maxTotal !== null)) {
      if (!nights) {
        filterError = "Choose check-in and checkout dates to search by stay total.";
      } else if (filters.minTotal !== null && filters.maxTotal !== null && filters.minTotal > filters.maxTotal) {
        filterError = "Minimum stay total must be at most the maximum stay total.";
      } else {
        const totalPrice = stayTotalExpression(nights);
        const comparisons = [];
        if (filters.minTotal !== null) comparisons.push({ $gte: [totalPrice, filters.minTotal] });
        if (filters.maxTotal !== null) comparisons.push({ $lte: [totalPrice, filters.maxTotal] });
        conditions.push({ $expr: { $and: comparisons } });
      }
    }
    if (!filterError && guests && !(Number(filters.guests) >= 1 && Number(filters.guests) <= 30)) {
      filterError = "Choose between 1 and 30 guests.";
    }
    if (!filterError && filters.guests) {
      const count = Number(filters.guests);
      const capacity = { maxGuests: { $gte: count } };
      conditions.push(count <= 4 ? { $or: [capacity, { maxGuests: { $exists: false } }] } : capacity);
    }
    if (!filterError && hasDates) {
      const unavailable = await Booking.distinct("listing", {
        status: "confirmed", checkIn: { $lt: filters.checkOut }, checkOut: { $gt: filters.checkIn },
      });
      if (unavailable.length) conditions.push({ _id: { $nin: unavailable } });
      conditions.push({ owner: { $type: "objectId" }, price: { $type: "number", $gte: 0 } });
    }
    const match = conditions.length ? { $and: conditions } : {};
    const requestedPage = typeof page === "string" && /^\d+$/.test(page) ? Math.max(Number(page), 1) : 1;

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
    const sortByTotal = nights && (["price-asc", "price-desc"].includes(filters.sort)
      || (filters.recommend && filters.sort === "rating-desc"));
    const priceField = sortByTotal ? "stayTotal" : "price";
    let resultSort = sortOptions[filters.sort];
    if (filters.recommend && filters.sort === "rating-desc") {
      resultSort = { avgRating: -1, reviewCount: -1, [priceField]: 1, _id: 1 };
    } else if (sortByTotal) {
      resultSort = { stayTotal: resultSort.price, _id: 1 };
    }
    const projectStage = {
      $project: { title: 1, image: 1, location: 1, country: 1, price: 1, cleaningFee: 1, avgRating: 1, reviewCount: 1 },
    };
    const buildDataStages = (skipOffset) => {
      const pageStages = [
        ...(sortByTotal ? [{ $addFields: { stayTotal: stayTotalExpression(nights) } }] : []),
        { $sort: resultSort },
        { $skip: skipOffset },
        { $limit: pageSize },
      ];
      const orderedStages = filters.sort === "rating-desc"
        ? [...ratingStages, ...pageStages]
        : [...pageStages, ...ratingStages];
      return [...orderedStages, projectStage];
    };

    let total = 0;
    let allListing = [];
    if (!filterError) {
      const [facetResult] = await Listing.aggregate([
        { $match: match },
        {
          $facet: {
            metadata: [{ $count: "total" }],
            data: buildDataStages((requestedPage - 1) * pageSize),
          },
        },
      ]);
      total = facetResult?.metadata?.[0]?.total || 0;
      allListing = facetResult?.data || [];
    }
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const currentPage = Math.min(requestedPage, totalPages);
    const offset = (currentPage - 1) * pageSize;
    if (total > 0 && requestedPage > totalPages) {
      allListing = await Listing.aggregate([
        { $match: match },
        ...buildDataStages(offset),
      ]);
    }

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
      nights,
      quoteStay,
      recommendation: filters.recommend && currentPage === 1 ? allListing[0] : null,
      aiSearchEnabled: Boolean(process.env.GEMINI_API_KEY?.trim()),
      bookingToday: today(),
    });
  },

  // New - Show form to create new listing
  renderNewForm: (req, res) => {
    res.render("listings/new.ejs", { amenityOptions, bookingToken: req.session.bookingToken, aiCopyEnabled: Boolean(process.env.GEMINI_API_KEY?.trim()) });
  },

  quote: (req, res) => {
    const rate = parsePrice(req.query.rate);
    const cleaningFee = req.query.cleaningFee === undefined ? 0 : parsePrice(req.query.cleaningFee);
    const nights = Number(req.query.nights);
    if (rate === null || cleaningFee === null || typeof req.query.nights !== "string" || !Number.isInteger(nights) || nights < 1 || nights > maxNights) {
      return res.status(400).json({ error: "Enter a nightly rate, a valid cleaning fee, and a valid number of nights." });
    }
    const quote = quoteStay(rate, nights, cleaningFee);
    if (!Number.isFinite(quote.total)) return res.status(400).json({ error: "Enter a valid nightly rate." });
    res.set("Cache-Control", "public, max-age=300");
    return res.json(quote);
  },

  // Show - Show details of one listing (optimized to single DB query)
  show: async (req, res) => {
    let { id } = req.params;
    let listing = await Listing.findOne(req.listingPreview
      ? { _id: id, owner: req.user._id }
      : { _id: id, status: { $nin: ["draft", "paused"] } })
      .select("+latitude +longitude")
      .populate({
        path: "reviews",
        populate: {
          path: "author",
          select: "username fullName avatar",
        },
      })
      .populate("owner", "username fullName avatar bio createdAt");

    if (!listing || ((listing.status === "draft" || listing.status === "paused") && !req.listingPreview)) {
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
    const mapArea = Number.isFinite(listing.latitude) && Number.isFinite(listing.longitude)
      ? [listing.latitude, listing.longitude].map((coordinate) => Number(coordinate.toFixed(2)))
      : null;
    const { checkIn, checkOut, guests } = req.query;
    const hasSelectedDates = stayNights(checkIn, checkOut).length > 0;
    const bookedStays = await Booking.find({
      listing: listing._id, status: "confirmed", checkOut: { $gt: bookingToday },
    }).select("checkIn checkOut -_id").sort({ checkIn: 1 }).lean();

    let reviewEligibility = "guest";
    if (req.user) {
      if (listing.owner && listing.owner._id.equals(req.user._id)) {
        reviewEligibility = "owner";
      } else {
        const { findReviewableStay } = require("./reviewController");
        const { stay, hasAnyCompletedStay } = await findReviewableStay(listing._id, req.user._id);
        reviewEligibility = stay
          ? "eligible"
          : hasAnyCompletedStay
            ? "already_reviewed"
            : "no_completed_stay";
      }
    }

    res.render("listings/show.ejs", {
      listing,
      photos: getPhotos(listing),
      initialQuote: quoteStay(listing.price ?? 0, hasSelectedDates ? stayNights(checkIn, checkOut).length : 3, listing.cleaningFee),
      preview: Boolean(req.listingPreview),
      mapArea,
      bookingToday,
      selectedCheckIn: hasSelectedDates ? checkIn : "",
      selectedCheckOut: hasSelectedDates ? checkOut : "",
      selectedGuests: /^\d+$/.test(typeof guests === "string" ? guests : "") && Number(guests) >= 1 && Number(guests) <= listing.maxGuests
        ? Number(guests) : Math.min(2, listing.maxGuests),
      maxNights,
      bookedStays,
      bookingToken: req.session.bookingToken,
      idempotencyKey: require("node:crypto").randomUUID(),
      selectedAmenities: amenityOptions.filter(({ id }) => listing.amenities?.includes(id)),
      reviw: reviews,
      owner: listing.owner || { username: "Host" },
      avgRating,
      reviewCount,
      ratingBreakdown,
      reviewEligibility,
    });
  },

  create: (req, res) => saveListing(req, res, new Listing({ owner: req.user._id })),

  mine: async (req, res) => {
    const listings = await Listing.find({ owner: req.user._id })
      .select("title image images status location country price")
      .sort({ _id: -1 })
      .lean();
    res.render("listings/mine.ejs", { listings, bookingToken: req.session.bookingToken });
  },

  preview: async (req, res) => {
    req.listingPreview = true;
    return listingsController.show(req, res);
  },

  toggleStatus: async (req, res) => {
    const listing = await Listing.findOne({ _id: req.params.id, owner: req.user._id }).select("status");
    if (!listing) throw new ExpressError(404, "Listing not found");
    if (listing.status === "draft") {
      req.flash("error", "Publish your draft before pausing or unpausing it.");
      return res.redirect(303, "/listings/mine");
    }
    const nextStatus = listing.status === "paused" ? "published" : "paused";
    listing.status = nextStatus;
    await listing.save();
    req.flash("success", nextStatus === "paused" ? "Listing paused. Guests can no longer book it." : "Listing is live again.");
    return res.redirect(303, "/listings/mine");
  },

  renderEditForm: async (req, res) => {
    const listing = await Listing.findOne({ _id: req.params.id, owner: req.user._id })
      .select("+latitude +longitude +privateAddress");
    if (!listing) throw new ExpressError(404, "Listing not found");
    res.render("listings/update.ejs", {
      listing, photos: getPhotos(listing), amenityOptions, bookingToken: req.session.bookingToken,
      aiCopyEnabled: Boolean(process.env.GEMINI_API_KEY?.trim()),
    });
  },

  update: async (req, res) => {
    const listing = await Listing.findOne({ _id: req.params.id, owner: req.user._id })
      .select("+latitude +longitude +privateAddress");
    if (!listing) {
      await destroyPhotos(req.files || []);
      throw new ExpressError(404, "Listing not found");
    }
    return saveListing(req, res, listing);
  },

  // Delete - Delete a listing
  delete: async (req, res) => {
    let { id } = req.params;
    let delListing = await Listing.findByIdAndDelete(id);
    if (delListing) {
      await destroyPhotos(getPhotos(delListing));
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
  
};

module.exports = listingsController;
