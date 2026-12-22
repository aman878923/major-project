const mongoose = require("mongoose");
const amenityOptions = require("../utils/amenities");
const Schema = mongoose.Schema;
const photoSchema = new Schema({ url: String, filename: String }, { _id: false });

const listingSchema = new Schema({
  title: {
    type: String,
    required() { return this.status !== "draft"; },
  },
  image: {
   url:String,
   filename:String
  },
  photos: [photoSchema],
  status: { type: String, enum: ["draft", "published", "paused"], default: "published" },
  bookingMode: { type: String, enum: ["request", "instant"], default: "request" },
  cancellationPolicy: { type: String, enum: ["flexible", "moderate", "strict"], default: "flexible" },
  minNights: { type: Number, min: 1, max: 90, default: 1 },
  maxNights: { type: Number, min: 1, max: 90, default: 90 },
  checkInTime: { type: String, trim: true, default: "14:00" },
  checkOutTime: { type: String, trim: true, default: "11:00" },
  houseRules: { type: String, trim: true, default: "" },
  maxGuests: { type: Number, min: 1, max: 30, default: 4 },
  bedrooms: { type: Number, min: 0, max: 50 },
  beds: { type: Number, min: 0, max: 100 },
  bathrooms: { type: Number, min: 0, max: 50 },
  description: String,
  price: Number,
  cleaningFee: { type: Number, min: 0, default: 0 },
  location: String,
  country: String,
  latitude: { type: Number, min: -85, max: 85, select: false },
  longitude: { type: Number, min: -180, max: 180, select: false },
  privateAddress: { type: String, select: false },
  amenities: {
    type: [String],
    enum: amenityOptions.map(({ id }) => id),
    default: [],
  },
  category: {
    type: [String],
    default: ["trending"],
  },
  reviews: [
    {
      type: Schema.Types.ObjectId,
      ref: "Review",
    },
  ],
  owner: {
    type: Schema.Types.ObjectId,
    ref: "User",
  },
}, { optimisticConcurrency: true });

// Database Performance Indexes
listingSchema.index({ category: 1 });
listingSchema.index({ price: 1 });
listingSchema.index({ location: 1, country: 1 });
listingSchema.index({ owner: 1, status: 1 });
listingSchema.index({ status: 1, price: 1 });

const Listing = mongoose.model("Listing", listingSchema);
module.exports = Listing;
// db.listings.updateMany({},{$unset:{reviews:""}}) command to delete reviews key from object
