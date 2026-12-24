const mongoose = require("mongoose");

const { Schema } = mongoose;

const inquiryMessageSchema = new Schema({
  sender: { type: Schema.Types.ObjectId, ref: "User", required: true },
  senderRole: { type: String, enum: ["host", "guest"], required: true },
  senderName: { type: String, required: true },
  body: { type: String, trim: true, maxlength: 1000, required: true },
  at: { type: Date, default: Date.now },
});

const conversationSchema = new Schema({
  listing: { type: Schema.Types.ObjectId, ref: "Listing", required: true },
  listingTitle: { type: String, required: true },
  host: { type: Schema.Types.ObjectId, ref: "User", required: true },
  guest: { type: Schema.Types.ObjectId, ref: "User", required: true },
  messages: [inquiryMessageSchema],
  lastMessageAt: { type: Date, default: Date.now },
  lastMessagePreview: { type: String, default: "" },
  hostLastReadAt: { type: Date, default: null },
  guestLastReadAt: { type: Date, default: null },
}, { timestamps: true });

// One inquiry thread per guest per listing prevents duplicate conversation spam.
conversationSchema.index({ listing: 1, guest: 1 }, { unique: true });
conversationSchema.index({ host: 1, lastMessageAt: -1 });
conversationSchema.index({ guest: 1, lastMessageAt: -1 });

module.exports = mongoose.model("Conversation", conversationSchema);
