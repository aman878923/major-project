const mongoose = require("mongoose");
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

const Listing = mongoose.model("Listing", listingSchema);
module.exports = Listing;
// db.listings.updateMany({},{$unset:{reviews:""}}) command to delete reviews key from object
