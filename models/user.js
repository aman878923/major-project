const mongoose = require("mongoose");
const Schema = mongoose.Schema;
const passportLocalMongoose = require("passport-local-mongoose");

const userSchema = new Schema({
  email: {
    type: String,
    required: true,
    unique: true,
    lowercase: true,
    trim: true,
  },
  fullName: {
    type: String,
    trim: true,
    maxlength: 80,
    default: "",
  },
  bio: {
    type: String,
    trim: true,
    maxlength: 500,
    default: "",
  },
  phone: {
    type: String,
    trim: true,
    maxlength: 24,
    default: "",
  },
  avatar: {
    url: String,
    filename: String,
  },
  notificationPrefs: {
    bookingUpdates: { type: Boolean, default: true },
    marketingTips: { type: Boolean, default: false },
  },
  sessionVersion: {
    type: Number,
    default: 1,
  },
  notificationsLastReadAt: {
    type: Date,
    default: null,
  },
  resetPasswordToken: {
    type: String,
    select: false,
  },
  resetPasswordExpires: {
    type: Date,
    select: false,
  },
}, { timestamps: true });

userSchema.plugin(passportLocalMongoose);
module.exports = mongoose.model("User", userSchema);
