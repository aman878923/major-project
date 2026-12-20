const mongoose = require("mongoose");
const amenityOptions = require("../utils/amenities");
const Schema = mongoose.Schema;

const listingSchema = new Schema({
  title: {
    type: String,
    required: true,
  },
  image: {
   url:String,
   filename:String
  },
  description: String,
  price: Number,
  location: String,
  country: String,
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
});

// Database Performance Indexes
listingSchema.index({ category: 1 });
listingSchema.index({ price: 1 });
listingSchema.index({ location: 1, country: 1 });

const Listing = mongoose.model("Listing", listingSchema);
module.exports = Listing;
// db.listings.updateMany({},{$unset:{reviews:""}}) command to delete reviews key from object
