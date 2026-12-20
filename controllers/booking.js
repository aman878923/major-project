const mongoose = require("mongoose");
const Booking = require("../models/booking");
const Listing = require("../models/listing");
const ExpressError = require("../utils/ExpressError");

const DAY = 86_400_000;
const MAX_NIGHTS = 90;
const dateKey = (date = new Date()) => date.toISOString().slice(0, 10);

function parseDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return NaN;
  const time = Date.parse(value);
  return Number.isFinite(time) && dateKey(new Date(time)) === value ? time : NaN;
}

function flashBack(req, res, path, type, message) {
  req.flash(type, message);
  return res.redirect(303, path);
}

async function cancelIfListingRemoved(booking) {
  if (await Listing.exists({ _id: booking.listing })) return false;
  await Booking.updateOne(
    { _id: booking._id, status: { $in: ["pending", "confirmed"] }, checkOut: { $gt: dateKey() } },
    { $set: { status: "cancelled" } }
  );
  return true;
}

module.exports.show = (hosting) => async (req, res) => {
  const today = dateKey();
  const role = hosting ? "host" : "guest";
  const bookings = await Booking.find({ [role]: req.user._id })
    .sort({ checkIn: 1, createdAt: -1 })
    .populate("listing", "title")
    .populate(hosting ? "guest" : "host", "username")
    .lean();

  const listings = new Map();
  if (hosting) {
    for (const booking of bookings) {
      if (booking.listing) listings.set(String(booking.listing._id), booking.listing.title);
    }
  }
  const selectedListing = listings.has(req.query.listing) ? req.query.listing : "";
  const groups = { Pending: [], Upcoming: [], "In progress": [], History: [] };
  for (const booking of bookings) {
    if (selectedListing && String(booking.listing?._id) !== selectedListing) continue;
    let group = "History";
    if (booking.status === "pending") {
      if (!booking.listing) booking.status = "cancelled";
      else if (booking.checkIn < today) booking.status = "expired";
      else group = "Pending";
    }
    if (booking.status === "confirmed" && booking.checkOut > today) {
      if (!booking.listing) booking.status = "cancelled";
      else group = booking.checkIn > today ? "Upcoming" : "In progress";
    }
    groups[group].push(booking);
  }
  groups.History.reverse();

  res.render("bookings/index.ejs", {
    hosting, groups, listings, selectedListing, today, bookingToken: req.session.bookingToken,
  });
};

module.exports.create = async (req, res) => {
  const { id } = req.params;
  if (!mongoose.isObjectIdOrHexString(id)) throw new ExpressError(404, "Listing not found");
  const listing = await Listing.findById(id).select("title owner price");
  if (!listing) throw new ExpressError(404, "Listing not found");

  const path = `/listings/${id}#bookingCard`;
  if (!listing.owner || listing.owner.equals(req.user._id)) {
    return flashBack(req, res, path, "error", "This listing cannot be booked by your account.");
  }

  const { checkIn, checkOut, guests, quotedRate } = req.body;
  const start = parseDate(checkIn);
  const end = parseDate(checkOut);
  const nights = (end - start) / DAY;
  if (!(nights >= 1 && nights <= MAX_NIGHTS && checkIn >= dateKey())) {
    return flashBack(req, res, path, "error", "Choose a current or future check-in and a stay of 1–90 nights.");
  }
  if (!["1", "2", "3", "4"].includes(guests)) {
    return flashBack(req, res, path, "error", "Choose between 1 and 4 guests.");
  }

  const base = listing.price * nights;
  const total = Math.round((base + 500 + Math.round(base * 0.18)) * 100) / 100;
  if (!Number.isFinite(total) || listing.price < 0) {
    return flashBack(req, res, path, "error", "This listing has no valid nightly rate.");
  }
  if (quotedRate !== String(listing.price)) {
    return flashBack(req, res, path, "error", "The nightly price changed. Review the updated total and submit again.");
  }

  if (await Booking.exists({
    listing: listing._id, status: "confirmed", checkIn: { $lt: checkOut }, checkOut: { $gt: checkIn },
  })) {
    return flashBack(req, res, path, "error", "Those dates are unavailable. Choose another stay.");
  }

  await Booking.init();
  try {
    const booking = await Booking.create({
      listing: listing._id,
      listingTitle: listing.title,
      host: listing.owner,
      guest: req.user._id,
      checkIn,
      checkOut,
      guests: Number(guests),
      nightlyRate: listing.price,
      total,
      bookedNights: Array.from({ length: nights }, (_, index) => dateKey(new Date(start + index * DAY))),
    });
    if (await cancelIfListingRemoved(booking)) {
      return flashBack(req, res, "/trips", "error", "The listing was removed before your request could be made.");
    }
  } catch (err) {
    if (err.code !== 11000) throw err;
    return flashBack(req, res, "/trips", "error", "You already have a pending request for those dates.");
  }

  return flashBack(req, res, "/trips", "success", "Request sent. Check My Trips for the host’s response.");
};

const transitions = {
  accept: { role: "host", from: "pending", to: "confirmed", dateOperator: "$gte" },
  decline: { role: "host", from: "pending", to: "declined", dateOperator: "$gte" },
  cancel: { role: "host", from: "confirmed", to: "cancelled", dateOperator: "$gt" },
  withdraw: { role: "guest", from: "pending", to: "withdrawn", dateOperator: "$gte" },
  cancelTrip: { role: "guest", from: "confirmed", to: "cancelled", dateOperator: "$gt" },
};

module.exports.transition = (action) => async (req, res) => {
  const { bookingId } = req.params;
  if (!mongoose.isObjectIdOrHexString(bookingId)) throw new ExpressError(404, "Booking not found");
  const { role, from, to, dateOperator } = transitions[action];
  const path = role === "host" ? "/hosting/bookings" : "/trips";
  const filter = { _id: bookingId, [role]: req.user._id };
  const booking = await Booking.findOne(filter).select("listing status");
  if (!booking) throw new ExpressError(404, "Booking not found");
  if (await cancelIfListingRemoved(booking)) {
    return flashBack(req, res, path, "error", "This listing has been removed.");
  }
  if (action === "accept") await Booking.init();

  try {
    const updated = await Booking.findOneAndUpdate(
      { ...filter, status: from, checkIn: { [dateOperator]: dateKey() } },
      { $set: { status: to } },
      { new: true }
    );
    if (!updated) return flashBack(req, res, path, "error", "This booking can no longer be changed with that action.");
    if (action === "accept" && await cancelIfListingRemoved(updated)) {
      return flashBack(req, res, path, "error", "The listing was removed before the booking could be confirmed.");
    }
  } catch (err) {
    if (err.code !== 11000 || action !== "accept") throw err;
    return flashBack(req, res, path, "error", "These dates overlap a confirmed booking. Decline the request or leave it pending.");
  }

  return flashBack(req, res, path, "success", `Booking ${to}.`);
};

module.exports.today = dateKey;
module.exports.maxNights = MAX_NIGHTS;
