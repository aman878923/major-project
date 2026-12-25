// controllers/reviewController.js

const Listing = require("../models/listing");
const Review = require("../models/review");
const Booking = require("../models/booking");
const { reviewSchema } = require("../schema");
const { todayKey } = require("../utils/bookingDates");
const ExpressError = require("../utils/ExpressError");

async function findReviewableStay(listingId, userId) {
  const today = todayKey();
  const stays = await Booking.find({
    listing: listingId,
    guest: userId,
    kind: { $ne: "block" },
    $or: [
      { status: "completed" },
      { status: "confirmed", checkOut: { $lte: today } },
    ],
  })
    .select("_id status checkOut")
    .sort({ checkOut: -1 })
    .lean();

  if (!stays.length) {
    return { stay: null, hasAnyCompletedStay: false };
  }

  const reviewed = await Review.find({
    booking: { $in: stays.map((s) => s._id) },
  })
    .select("booking")
    .lean();
  const reviewedSet = new Set(reviewed.map((r) => String(r.booking)));
  const eligible = stays.find((s) => !reviewedSet.has(String(s._id))) || null;
  return { stay: eligible, hasAnyCompletedStay: true };
}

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

  findReviewableStay,

  createReview: async (req, res) => {
    const { id } = req.params;
    const resultListing = await Listing.findOne({ _id: id, status: { $nin: ["draft", "paused"] } });
    if (!resultListing) {
      req.flash("error", "Listing does not exist");
      return res.redirect("/listings");
    }

    if (resultListing.owner && resultListing.owner.equals(req.user._id)) {
      req.flash("error", "Hosts cannot review their own listing.");
      return res.redirect(`/listings/${id}#reviewsSection`);
    }

    const { stay: eligibleStay, hasAnyCompletedStay } = await findReviewableStay(resultListing._id, req.user._id);
    if (!eligibleStay) {
      req.flash(
        "error",
        hasAnyCompletedStay
          ? "You have already reviewed your completed stay at this listing."
          : "Only guests who have completed a stay here can leave a review."
      );
      return res.redirect(`/listings/${id}#reviewsSection`);
    }

    // Lazily promote confirmed past stays to completed
    if (eligibleStay.status === "confirmed") {
      const now = new Date();
      await Booking.updateOne(
        { _id: eligibleStay._id, status: "confirmed", checkOut: { $lte: todayKey(now) } },
        {
          $set: { status: "completed", completedAt: now },
          $push: {
            statusHistory: {
              from: "confirmed",
              to: "completed",
              actorRole: "system",
              note: "Stay checkout date passed",
              at: now,
            },
          },
        }
      );
    }

    const newReview = new Review({
      rating: req.body.rating,
      comment: req.body.comment,
      author: req.user._id,
      booking: eligibleStay._id,
      verifiedStay: true,
    });

    try {
      await newReview.save();
    } catch (err) {
      if (err.code === 11000) {
        req.flash("error", "You have already submitted a review for this stay.");
        return res.redirect(`/listings/${id}#reviewsSection`);
      }
      throw err;
    }

    resultListing.reviews.push(newReview);
    await resultListing.save();
    req.flash("success", "Verified stay review added successfully");
    return res.redirect(`/listings/${id}#reviewsSection`);
  },

  deleteReview: async (req, res) => {
    let { id, reviewId } = req.params;
    await Listing.findByIdAndUpdate(id, { $pull: { reviews: reviewId } });
    await Review.findByIdAndDelete(reviewId);
    req.flash("success", "Review deleted successfully");
    res.redirect(`/listings/${id}#reviewsSection`);
  },
};

module.exports = reviewController;
