// controllers/reviewController.js

const Listing = require("../models/listing");
const Review = require("../models/review");
const { reviewSchema } = require("../schema");
const ExpressError = require("../utils/ExpressError");

const reviewController = {
  validateReview: (req, res, next) => {
    let result = reviewSchema.validate(req.body);
    if (result.error) {
      let errMsg = result.error.details.map((el) => el.message).join(",");
      throw new ExpressError(400, errMsg);
    } else {
      next();
    }
  },

  createReview: async (req, res) => {
    let { id } = req.params;
    let resultListing = await Listing.findOne({ _id: id, status: { $ne: "draft" } });
    if (!resultListing) {
      req.flash("error", "Listing does not exist");
      return res.redirect("/listings");
    }
    let newReview = new Review(req.body);
    newReview.author = req.user._id;
    resultListing.reviews.push(newReview);
    await newReview.save();
    await resultListing.save();
    req.flash("success", "Review added successfully");
    res.redirect(`/listings/${id}`);
  },

  deleteReview: async (req, res) => {
    let { id, reviewId } = req.params;
    await Listing.findByIdAndUpdate(id, { $pull: { reviews: reviewId } });
    await Review.findByIdAndDelete(reviewId);
    req.flash("success", "Review deleted successfully");
    res.redirect(`/listings/${id}`);
  },
};

module.exports = reviewController;
