const mongoose = require("mongoose");

const { Schema } = mongoose;
const isGuestStay = function () { return this.kind !== "block"; };
const notificationSchema = new Schema({
  audience: { type: String, enum: ["host", "guest", "both"], required: true },
  message: { type: String, required: true },
  at: { type: Date, default: Date.now },
}, { _id: false });

const messageSchema = new Schema({
  sender: { type: Schema.Types.ObjectId, ref: "User", required: true },
  senderRole: { type: String, enum: ["host", "guest"], required: true },
  senderName: { type: String, required: true },
  body: { type: String, trim: true, maxlength: 1000, required: true },
  at: { type: Date, default: Date.now },
});

const statusHistorySchema = new Schema({
  from: { type: String, default: null },
  to: { type: String, required: true },
  actor: { type: Schema.Types.ObjectId, ref: "User", default: null },
  actorRole: { type: String, enum: ["guest", "host", "system"], default: "system" },
  note: { type: String, trim: true, maxlength: 300 },
  at: { type: Date, default: Date.now },
}, { _id: false });

const bookingSchema = new Schema({
  listing: { type: Schema.Types.ObjectId, ref: "Listing", required: true },
  listingTitle: { type: String, required: true },
  host: { type: Schema.Types.ObjectId, ref: "User", required: true },
  kind: { type: String, enum: ["stay", "block"], default: "stay" },
  guest: { type: Schema.Types.ObjectId, ref: "User", required: isGuestStay },
  checkIn: { type: String, required: true },
  checkOut: { type: String, required: true },
  guests: { type: Number, required: isGuestStay },
  nightlyRate: { type: Number, required: isGuestStay },
  total: { type: Number, required: isGuestStay },
  subtotal: Number,
  cleaningFee: Number,
  estimatedTax: Number,
  guestMessage: { type: String, trim: true, maxlength: 500 },
  arrivalWindow: { type: String, trim: true, maxlength: 60 },
  cancellationPolicy: { type: String, enum: ["flexible", "moderate", "strict"], default: "flexible" },
  refundAmount: Number,
  refundPercentage: Number,
  checkInCode: { type: String, select: false },
  checkedInAt: { type: Date, default: null },
  checkedInBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
  completedAt: { type: Date, default: null },
  idempotencyKey: { type: String },
  statusHistory: [statusHistorySchema],
  messages: [messageSchema],
  notifications: [notificationSchema],
  bookedNights: { type: [String], required: true },
  status: {
    type: String,
    enum: ["pending", "confirmed", "completed", "declined", "withdrawn", "cancelled", "expired"],
    default: "pending",
    required: true,
  },
}, { timestamps: true });

// Confirmed stays and calendar blocks share the same unique night index.
bookingSchema.index({ listing: 1, bookedNights: 1 }, {
  unique: true,
  partialFilterExpression: { status: "confirmed" },
});
bookingSchema.index({ listing: 1, guest: 1, checkIn: 1, checkOut: 1 }, {
  unique: true,
  partialFilterExpression: { status: "pending" },
});
bookingSchema.index({ guest: 1, idempotencyKey: 1 }, {
  unique: true,
  partialFilterExpression: { idempotencyKey: { $type: "string" } },
});
bookingSchema.index({ host: 1, checkIn: 1 });
bookingSchema.index({ guest: 1, checkIn: 1 });
bookingSchema.index({ host: 1, updatedAt: -1 });
bookingSchema.index({ guest: 1, updatedAt: -1 });

module.exports = mongoose.model("Booking", bookingSchema);
