const mongoose = require("mongoose");
const Booking = require("../models/booking");
const Listing = require("../models/listing");
const ExpressError = require("../utils/ExpressError");
const { quoteStay } = require("../utils/stayPricing");

const { MAX_NIGHTS, RESPONSE_WINDOW, dateKey, stayNights, responseDeadline } = require("../utils/bookingDates");

function flashBack(req, res, path, type, message) {
  req.flash(type, message);
  return res.redirect(303, path);
}

async function cancelIfListingRemoved(booking) {
  if (await Listing.exists({ _id: booking.listing })) return false;
  await Booking.updateOne(
    { _id: booking._id, status: { $in: ["pending", "confirmed"] }, checkOut: { $gt: dateKey() } },
    {
      $set: { status: "cancelled" },
      $push: { notifications: { audience: "guest", message: "The listing was removed and your booking was cancelled.", at: new Date() } },
    }
  );
  return true;
}

module.exports.show = (hosting) => async (req, res) => {
  const now = new Date();
  const today = dateKey(now);
  const role = hosting ? "host" : "guest";
  const bookings = await Booking.find({ [role]: req.user._id, kind: { $ne: "block" } })
    .sort({ checkIn: 1, createdAt: -1 })
    .populate("listing", hosting ? "title" : "title +privateAddress")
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
      else if (responseDeadline(booking) <= now) booking.status = "expired";
      else {
        booking.deadline = responseDeadline(booking);
        group = "Pending";
      }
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
  const listing = await Listing.findOne({ _id: id, status: { $ne: "draft" } }).select("title owner price cleaningFee maxGuests");
  if (!listing) throw new ExpressError(404, "Listing not found");

  const path = `/listings/${id}#bookingCard`;
  if (!listing.owner || listing.owner.equals(req.user._id)) {
    return flashBack(req, res, path, "error", "This listing cannot be booked by your account.");
  }

  const { checkIn, checkOut, guests, quotedRate, quotedTotal } = req.body;
  const now = new Date();
  const bookedNights = stayNights(checkIn, checkOut, now);
  if (!bookedNights.length) {
    return flashBack(req, res, path, "error", "Choose a current or future check-in and a stay of 1–90 nights.");
  }
  if (typeof guests !== "string" || !/^[1-9]\d*$/.test(guests) || Number(guests) > listing.maxGuests) {
    return flashBack(req, res, path, "error", `This listing allows up to ${listing.maxGuests} guests.`);
  }

  const { subtotal, cleaningFee, total } = quoteStay(listing.price, bookedNights.length, listing.cleaningFee);
  if (!Number.isFinite(total) || listing.price < 0) {
    return flashBack(req, res, path, "error", "This listing has no valid nightly rate.");
  }
  if (quotedRate !== String(listing.price)) {
    return flashBack(req, res, path, "error", "The nightly price changed. Review the updated total and submit again.");
  }
  if (quotedTotal && quotedTotal !== String(total)) {
    return flashBack(req, res, path, "error", "The stay total changed. Review the updated estimate and submit again.");
  }

  if (await Booking.exists({
    listing: listing._id, status: "confirmed", checkIn: { $lt: checkOut }, checkOut: { $gt: checkIn },
  })) {
    return flashBack(req, res, path, "error", "Those dates are unavailable. Choose another stay.");
  }

  await Booking.init();
  // Release the pending-request index entry when the same guest retries expired dates.
  await Booking.updateMany({
    listing: listing._id, guest: req.user._id, checkIn, checkOut, status: "pending",
    createdAt: { $lte: new Date(+now - RESPONSE_WINDOW) },
  }, { $set: { status: "expired" } });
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
      subtotal,
      cleaningFee,
      total,
      bookedNights,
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
  accept: { role: "host", from: "pending", to: "confirmed", message: "The host accepted your booking request." },
  decline: { role: "host", from: "pending", to: "declined", message: "The host declined your booking request." },
  cancel: { role: "host", from: "confirmed", to: "cancelled", message: "The host cancelled your stay." },
  withdraw: { role: "guest", from: "pending", to: "withdrawn", message: "The guest withdrew their booking request." },
  cancelTrip: { role: "guest", from: "confirmed", to: "cancelled", message: "The guest cancelled their stay." },
};

module.exports.transition = (action) => async (req, res) => {
  const { bookingId } = req.params;
  if (!mongoose.isObjectIdOrHexString(bookingId)) throw new ExpressError(404, "Booking not found");
  const { role, from, to, message } = transitions[action];
  const path = role === "host" ? "/hosting/bookings" : "/trips";
  const filter = { _id: bookingId, [role]: req.user._id, kind: { $ne: "block" } };
  const booking = await Booking.findOne(filter).select("listing status");
  if (!booking) throw new ExpressError(404, "Booking not found");
  if (await cancelIfListingRemoved(booking)) {
    return flashBack(req, res, path, "error", "This listing has been removed.");
  }
  if (action === "accept") await Booking.init();

  try {
    const now = new Date();
    const timing = from === "pending"
      ? { checkIn: { $gte: dateKey(now) }, createdAt: { $gt: new Date(+now - RESPONSE_WINDOW) } }
      : { checkIn: { $gt: dateKey(now) } };
    const updated = await Booking.findOneAndUpdate(
      { ...filter, ...timing, status: from },
      {
        $set: { status: to },
        $push: { notifications: { audience: role === "host" ? "guest" : "host", message, at: now } },
      },
      { new: true }
    );
    if (!updated) return flashBack(req, res, path, "error", "This booking can no longer be changed with that action.");
    if (action === "accept" && await cancelIfListingRemoved(updated)) {
      return flashBack(req, res, path, "error", "The listing was removed before the booking could be confirmed.");
    }
  } catch (err) {
    if (err.code !== 11000 || action !== "accept") throw err;
    return flashBack(req, res, path, "error", "These dates overlap a confirmed stay or host block. Decline the request or leave it pending.");
  }

  return flashBack(req, res, path, "success", `Booking ${to}.`);
};

module.exports.today = dateKey;
module.exports.maxNights = MAX_NIGHTS;
