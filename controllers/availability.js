const mongoose = require("mongoose");
const Booking = require("../models/booking");
const Listing = require("../models/listing");
const ExpressError = require("../utils/ExpressError");
const { DAY, MAX_NIGHTS, RESPONSE_WINDOW, dateKey, todayKey, parseDate, stayNights } = require("../utils/bookingDates");

const calendarPath = "/hosting/availability";
const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function redirect(req, res, path, type, message) {
  req.flash(type, message);
  res.redirect(303, path);
}

async function ownedListing(id, owner) {
  if (!mongoose.isObjectIdOrHexString(id)) throw new ExpressError(404, "Listing not found");
  const listing = await Listing.findOne({ _id: id, owner }).select("title");
  if (!listing) throw new ExpressError(404, "Listing not found");
  return listing;
}

module.exports.show = async (req, res) => {
  const listings = await Listing.find({ owner: req.user._id }).select("title").sort({ title: 1 }).lean();
  const selected = req.query.listing === undefined
    ? listings[0]
    : listings.find((listing) => String(listing._id) === req.query.listing);
  if (req.query.listing !== undefined && !selected) throw new ExpressError(404, "Listing not found");

  const today = todayKey();
  const month = req.query.month ?? today.slice(0, 7);
  const start = typeof month === "string" ? parseDate(`${month}-01`) : NaN;
  if (!Number.isFinite(start) || month < "1900-01" || month > "9998-12") {
    throw new ExpressError(400, "Choose a valid calendar month.");
  }
  const next = new Date(start);
  next.setUTCMonth(next.getUTCMonth() + 1);
  const previous = new Date(start);
  previous.setUTCMonth(previous.getUTCMonth() - 1);
  const nextMonth = dateKey(next);
  const stays = selected ? await Booking.find({
    listing: selected._id, status: "confirmed", checkIn: { $lt: nextMonth }, checkOut: { $gt: `${month}-01` },
  }).select("kind checkIn checkOut bookedNights").sort({ checkIn: 1 }).lean() : [];
  const occupied = new Map();
  for (const stay of stays) {
    for (const night of stay.bookedNights) occupied.set(night, stay.kind === "block" ? "Blocked" : "Booked");
  }
  const days = Array.from({ length: new Date(start).getUTCDay() }, () => null);
  for (let time = start; time < +next; time += DAY) {
    const day = dateKey(new Date(time));
    days.push({ day, status: occupied.get(day) || (day < today ? "" : "Open") });
  }
  while (days.length % 7) days.push(null);

  res.render("bookings/availability.ejs", {
    listings, selected, month, days, weekdays, today, maxNights: MAX_NIGHTS,
    monthLabel: new Intl.DateTimeFormat("en", { month: "long", year: "numeric", timeZone: "UTC" }).format(start),
    previousMonth: month === "1900-01" ? null : dateKey(previous).slice(0, 7),
    nextMonth: month === "9998-12" ? null : nextMonth.slice(0, 7),
    blocks: stays.filter((stay) => stay.kind === "block" && stay.checkOut > today),
    bookingToken: req.session.bookingToken,
  });
};

module.exports.block = async (req, res) => {
  const listing = await ownedListing(req.params.id, req.user._id);
  const { checkIn, checkOut } = req.body;
  const path = `${calendarPath}?listing=${listing._id}`;
  const bookedNights = stayNights(checkIn, checkOut);
  if (!bookedNights.length) {
    return redirect(req, res, path, "error", `Choose a current or future first night and a range of 1–${MAX_NIGHTS} nights.`);
  }

  try {
    const block = await Booking.create({
      listing: listing._id, listingTitle: listing.title, host: req.user._id,
      kind: "block", status: "confirmed", checkIn, checkOut, bookedNights,
    });
    if (!await Listing.exists({ _id: listing._id, owner: req.user._id })) {
      await Booking.deleteOne({ _id: block._id, kind: "block" });
      return redirect(req, res, calendarPath, "error", "This listing is no longer available.");
    }
  } catch (err) {
    if (err.code !== 11000) throw err;
    return redirect(req, res, `${path}&month=${checkIn.slice(0, 7)}`, "error", "These dates overlap a confirmed stay or an existing block.");
  }

  const pendingOverlapCount = await Booking.countDocuments({
    listing: listing._id,
    kind: { $ne: "block" },
    status: "pending",
    checkIn: { $lt: checkOut },
    checkOut: { $gt: checkIn },
    createdAt: { $gt: new Date(Date.now() - RESPONSE_WINDOW) },
  });
  const blockMsg = pendingOverlapCount > 0
    ? `Dates blocked. Note: ${pendingOverlapCount} overlapping pending ${pendingOverlapCount === 1 ? "request" : "requests"} cannot be accepted while blocked — review or decline ${pendingOverlapCount === 1 ? "it" : "them"} in Host Bookings.`
    : "Dates blocked.";
  return redirect(req, res, `${path}&month=${checkIn.slice(0, 7)}`, "success", blockMsg);
};

module.exports.unblock = async (req, res) => {
  const listing = await ownedListing(req.params.id, req.user._id);
  const { blockId } = req.params;
  if (!mongoose.isObjectIdOrHexString(blockId)) throw new ExpressError(404, "Calendar block not found");
  const block = await Booking.findOneAndDelete({
    _id: blockId, listing: listing._id, host: req.user._id, kind: "block", status: "confirmed",
    checkOut: { $gt: todayKey() },
  });
  if (!block) throw new ExpressError(404, "Calendar block not found");
  return redirect(req, res, `${calendarPath}?listing=${listing._id}`, "success", "Dates reopened.");
};
