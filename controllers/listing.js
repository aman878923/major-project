// controllers/listings.js

const Listing = require("../models/listing");
const User = require("../models/user.js");
const Review = require("../models/review");
const ExpressError = require("../utils/ExpressError");
const { listingSchema } = require("../schema.js");
const { cloudinary } = require("../cloudConfig.js");


const listingsController = {
  // Index - Show all listings or filter by category
  index: async (req, res) => {
    const { category, search, sort = "featured" } = req.query;
    let query = {};

    if (category && category !== "all") {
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

      const keywords = categoryKeywordMap[category.toLowerCase()] || [category];
      const regexPatterns = keywords
        .map((kw) => ({ title: { $regex: kw, $options: "i" } }))
        .concat(keywords.map((kw) => ({ description: { $regex: kw, $options: "i" } })))
        .concat(keywords.map((kw) => ({ location: { $regex: kw, $options: "i" } })))
        .concat([{ category: { $regex: category, $options: "i" } }]);

      query = { $or: regexPatterns };
    }

    let sortOption = {};
    if (sort === "price-asc") sortOption = { price: 1 };
    else if (sort === "price-desc") sortOption = { price: -1 };
    else if (sort === "newest") sortOption = { _id: -1 };

    let allListing = await Listing.find(query)
      .populate("reviews", "rating")
      .sort(sortOption)
      .lean();

    allListing = allListing.map((l) => {
      const reviewCount = l.reviews ? l.reviews.length : 0;
      const avgRating = reviewCount > 0
        ? (l.reviews.reduce((acc, r) => acc + (r.rating || 0), 0) / reviewCount).toFixed(2)
        : null;
      return { ...l, avgRating, reviewCount };
    });

    if (sort === "rating-desc") {
      allListing.sort((a, b) => (parseFloat(b.avgRating) || 0) - (parseFloat(a.avgRating) || 0));
    }

    res.render("listings/index.ejs", {
      allListing,
      activeCategory: category || "all",
      searchQuery: search || "",
      currentSort: sort,
    });
  },

  // New - Show form to create new listing
  renderNewForm: (req, res) => {
    res.render("listings/new.ejs");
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

    res.render("listings/show.ejs", {
      listing,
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
    res.render("listings/update.ejs", { listing, modifiedImgUrl });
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
  // to search a listing
  search: async (req, res) => {
    const searchText = (req.query.search || "").trim();
    const sort = req.query.sort || "featured";
    const sanitizedSearch = searchText.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const regex = new RegExp(sanitizedSearch, "i");

    const query = {
      $or: [
        { title: { $regex: regex } },
        { description: { $regex: regex } },
        { location: { $regex: regex } },
        { country: { $regex: regex } },
        { category: { $regex: regex } },
      ],
    };

    let sortOption = {};
    if (sort === "price-asc") sortOption = { price: 1 };
    else if (sort === "price-desc") sortOption = { price: -1 };
    else if (sort === "newest") sortOption = { _id: -1 };

    let allListing = await Listing.find(query)
      .populate("reviews", "rating")
      .sort(sortOption)
      .lean();

    allListing = allListing.map((l) => {
      const reviewCount = l.reviews ? l.reviews.length : 0;
      const avgRating = reviewCount > 0
        ? (l.reviews.reduce((acc, r) => acc + (r.rating || 0), 0) / reviewCount).toFixed(2)
        : null;
      return { ...l, avgRating, reviewCount };
    });

    if (sort === "rating-desc") {
      allListing.sort((a, b) => (parseFloat(b.avgRating) || 0) - (parseFloat(a.avgRating) || 0));
    }

    res.render("listings/index.ejs", {
      allListing,
      activeCategory: "all",
      searchQuery: searchText,
      currentSort: sort,
    });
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
      next();
    }
  },
};

module.exports = listingsController;
