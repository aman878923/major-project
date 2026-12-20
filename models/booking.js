const mongoose = require("mongoose");

const { Schema } = mongoose;

const bookingSchema = new Schema({
  listing: { type: Schema.Types.ObjectId, ref: "Listing", required: true },
  listingTitle: { type: String, required: true },
  host: { type: Schema.Types.ObjectId, ref: "User", required: true },
  guest: { type: Schema.Types.ObjectId, ref: "User", required: true },
  checkIn: { type: String, required: true },
  checkOut: { type: String, required: true },
  guests: { type: Number, required: true },
  nightlyRate: { type: Number, required: true },
  total: { type: Number, required: true },
  bookedNights: { type: [String], required: true },
  status: {
    type: String,
    enum: ["pending", "confirmed", "declined", "withdrawn", "cancelled"],
    default: "pending",
    required: true,
  },
}, { timestamps: true });

// MongoDB enforces one confirmed booking per listing and occupied night.
bookingSchema.index({ listing: 1, bookedNights: 1 }, {
  unique: true,
  partialFilterExpression: { status: "confirmed" },
});
bookingSchema.index({ listing: 1, guest: 1, checkIn: 1, checkOut: 1 }, {
  unique: true,
  partialFilterExpression: { status: "pending" },
});
bookingSchema.index({ host: 1, checkIn: 1 });
bookingSchema.index({ guest: 1, checkIn: 1 });

module.exports = mongoose.model("Booking", bookingSchema);
