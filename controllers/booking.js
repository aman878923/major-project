const mongoose = require("mongoose");
const Booking = require("../models/booking");
const Listing = require("../models/listing");
const User = require("../models/user");
const ExpressError = require("../utils/ExpressError");
const { quoteStay, calculateRefund } = require("../utils/stayPricing");
const { sendBookingNotificationEmail } = require("../utils/mailer");
const { countUnreadNotifications } = require("../utils/bookingNotifications");
const { emitToUser } = require("../utils/socket");
const { streamReceiptPdf } = require("../utils/receiptPdf");
const {
  generateCheckInCode,
  timingSafeEqualStr,
  signReceipt,
  verifyReceiptSignature,
  generateQrDataUrl,
  generateQrBuffer,
} = require("../utils/bookingSecurity");

const { MAX_NIGHTS, RESPONSE_WINDOW, todayKey, stayNights, responseDeadline } = require("../utils/bookingDates");

function flashBack(req, res, path, type, message) {
  req.flash(type, message);
  return res.redirect(303, path);
}

function pushRealtimeNotification(userId, eventPayload = {}) {
  if (!userId) return;
  User.findById(userId)
    .select("_id notificationsLastReadAt")
    .lean()
    .then(async (user) => {
      if (!user) return;
      const unreadCount = await countUnreadNotifications(user);
      emitToUser(userId, "notifications:updated", { unreadCount, ...eventPayload });
    })
    .catch((err) => {
      console.warn("Realtime notification emit failed:", err.message);
    });
}

function notifyUserByEmail(userId, payload) {
  if (!userId) return;
  User.findById(userId)
    .select("email notificationPrefs")
    .lean()
    .then((user) => {
      if (user?.email && user.notificationPrefs?.bookingUpdates !== false) {
        return sendBookingNotificationEmail({ to: user.email, ...payload });
      }
    })
    .catch((err) => {
      console.warn("Booking email notification failed:", err.message);
    });
}

async function cancelIfListingRemoved(booking) {
  if (await Listing.exists({ _id: booking.listing })) return false;
  const now = new Date();
  await Booking.updateOne(
    { _id: booking._id, status: { $in: ["pending", "confirmed"] }, checkOut: { $gt: todayKey(now) } },
    {
      $set: { status: "cancelled" },
      $push: {
        notifications: { audience: "guest", message: "The listing was removed and your booking was cancelled.", at: now },
        statusHistory: { from: booking.status || "pending", to: "cancelled", actorRole: "system", note: "Listing was removed", at: now },
      },
    }
  );
  return true;
}

module.exports.show = (hosting) => async (req, res) => {
  const now = new Date();
  const today = todayKey(now);
  const role = hosting ? "host" : "guest";
  const query = Booking.find({ [role]: req.user._id, kind: { $ne: "block" } })
    .sort({ checkIn: 1, createdAt: -1 })
    .populate("listing", hosting ? "title" : "title +privateAddress")
    .populate(hosting ? "guest" : "host", "username fullName avatar");
  if (!hosting) query.select("+checkInCode");
  const bookings = await query.lean();

  const listings = new Map();
  if (hosting) {
    for (const booking of bookings) {
      if (booking.listing) listings.set(String(booking.listing._id), booking.listing.title);
    }
  }
  const selectedListing = listings.has(req.query.listing) ? req.query.listing : "";
  const groups = { Pending: [], Upcoming: [], "In progress": [], History: [] };
  const completedIds = [];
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
    if (booking.status === "confirmed") {
      if (!booking.listing) booking.status = "cancelled";
      else if (booking.checkOut <= today) booking.status = "completed";
      else group = booking.checkIn > today ? "Upcoming" : "In progress";
    }
    if (booking.status === "completed" && !hosting) {
      completedIds.push(booking._id);
    }
    groups[group].push(booking);
  }
  if (completedIds.length) {
    const Review = require("../models/review");
    const existingReviews = await Review.find({ booking: { $in: completedIds } }).select("booking").lean();
    const reviewedSet = new Set(existingReviews.map((r) => String(r.booking)));
    for (const b of groups.History) {
      if (b.status === "completed") b.reviewed = reviewedSet.has(String(b._id));
    }
  }
  groups.History.reverse();

  res.render("bookings/index.ejs", {
    hosting, groups, listings, selectedListing, today, bookingToken: req.session.bookingToken,
  });
};

module.exports.create = async (req, res) => {
  const { id } = req.params;
  if (!mongoose.isObjectIdOrHexString(id)) throw new ExpressError(404, "Listing not found");
  const listing = await Listing.findOne({ _id: id, status: { $nin: ["draft", "paused"] } })
    .select("title owner price cleaningFee maxGuests bookingMode cancellationPolicy minNights maxNights");
  if (!listing) throw new ExpressError(404, "Listing not found");

  const path = `/listings/${id}#bookingCard`;
  if (!listing.owner || listing.owner.equals(req.user._id)) {
    return flashBack(req, res, path, "error", "This listing cannot be booked by your account.");
  }

  const { checkIn, checkOut, guests, quotedRate, quotedTotal, idempotencyKey, guestMessage, arrivalWindow } = req.body;
  const now = new Date();
  const cleanIdempotencyKey = typeof idempotencyKey === "string" && /^[a-zA-Z0-9_-]{8,64}$/.test(idempotencyKey.trim())
    ? idempotencyKey.trim()
    : undefined;
  if (cleanIdempotencyKey) {
    const existing = await Booking.findOne({ guest: req.user._id, idempotencyKey: cleanIdempotencyKey }).select("_id").lean();
    if (existing) {
      return flashBack(req, res, `/trips#booking-${existing._id}`, "success", "This booking request was already submitted.");
    }
  }

  const bookedNights = stayNights(checkIn, checkOut, now);
  const minNights = listing.minNights || 1;
  const maxStayNights = listing.maxNights || MAX_NIGHTS;
  if (!bookedNights.length) {
    return flashBack(req, res, path, "error", "Choose a current or future check-in and a stay of 1–90 nights.");
  }
  if (bookedNights.length < minNights || bookedNights.length > maxStayNights) {
    return flashBack(req, res, path, "error", `This stay requires between ${minNights} and ${maxStayNights} nights.`);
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
  if (typeof quotedTotal !== "string" || quotedTotal !== String(total)) {
    return flashBack(req, res, path, "error", "The stay total changed or was missing. Review the updated estimate and submit again.");
  }

  if (await Booking.exists({
    listing: listing._id, status: "confirmed", checkIn: { $lt: checkOut }, checkOut: { $gt: checkIn },
  })) {
    return flashBack(req, res, path, "error", "Those dates are unavailable. Choose another stay.");
  }

  // Release expired pending requests from this guest before checking for overlaps.
  const expiredCutoff = new Date(+now - RESPONSE_WINDOW);
  await Booking.updateMany({
    listing: listing._id, guest: req.user._id, status: "pending",
    createdAt: { $lte: expiredCutoff },
  }, {
    $set: { status: "expired" },
    $push: { statusHistory: { from: "pending", to: "expired", actorRole: "system", note: "Response window expired", at: now } },
  });

  if (await Booking.exists({
    listing: listing._id,
    guest: req.user._id,
    status: "pending",
    checkIn: { $lt: checkOut },
    checkOut: { $gt: checkIn },
  })) {
    return flashBack(req, res, "/trips", "error", "You already have a pending request overlapping those dates.");
  }

  const isInstant = listing.bookingMode === "instant";
  const cleanMessage = typeof guestMessage === "string" ? guestMessage.trim().slice(0, 500) : "";
  const cleanArrival = typeof arrivalWindow === "string" ? arrivalWindow.trim().slice(0, 60) : "";
  const notifications = isInstant
    ? [{ audience: "both", message: "Instant booking confirmed.", at: now }]
    : [];
  const initialMessages = cleanMessage
    ? [{
      sender: req.user._id,
      senderRole: "guest",
      senderName: req.user.fullName || req.user.username,
      body: cleanMessage,
      at: now,
    }]
    : [];
  const initialStatus = isInstant ? "confirmed" : "pending";
  const initialHistory = [{
    from: null,
    to: initialStatus,
    actor: req.user._id,
    actorRole: "guest",
    note: isInstant ? "Instant booking confirmed" : "Stay request submitted",
    at: now,
  }];

  let createdBookingId = null;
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
      guestMessage: cleanMessage || undefined,
      arrivalWindow: cleanArrival || undefined,
      cancellationPolicy: listing.cancellationPolicy || "flexible",
      checkInCode: isInstant ? generateCheckInCode() : undefined,
      idempotencyKey: cleanIdempotencyKey,
      statusHistory: initialHistory,
      messages: initialMessages,
      notifications,
      bookedNights,
      status: initialStatus,
    });
    createdBookingId = String(booking._id);
    if (await cancelIfListingRemoved(booking)) {
      return flashBack(req, res, "/trips", "error", "The listing was removed before your request could be made.");
    }
  } catch (err) {
    if (err.code !== 11000) throw err;
    if (cleanIdempotencyKey && err.keyPattern?.idempotencyKey) {
      return flashBack(req, res, "/trips", "success", "This booking request was already submitted.");
    }
    if (isInstant) {
      return flashBack(req, res, path, "error", "Those dates are unavailable. Choose another stay.");
    }
    return flashBack(req, res, "/trips", "error", "You already have a pending request for those dates.");
  }

  const baseUrl = `${req.protocol}://${req.get("host")}`;
  if (isInstant) {
    pushRealtimeNotification(listing.owner, {
      bookingId: createdBookingId,
      listingTitle: listing.title,
      message: "Instant booking confirmed.",
      role: "host",
      at: now.toISOString(),
    });
    pushRealtimeNotification(req.user._id, {
      bookingId: createdBookingId,
      listingTitle: listing.title,
      message: "Your instant booking is confirmed.",
      role: "guest",
      at: now.toISOString(),
    });
    const receiptUrl = `${baseUrl}/bookings/${createdBookingId}/receipt`;
    notifyUserByEmail(listing.owner, {
      subject: `New instant booking: ${listing.title}`,
      heading: "New instant booking confirmed",
      bodyText: `${req.user.username} booked ${listing.title} for ${checkIn} to ${checkOut} (${guests} guests). Total: ₹${total}.\nReceipt: ${receiptUrl}`,
      actionUrl: `${baseUrl}/hosting/bookings`,
      actionLabel: "Manage host bookings",
    });
    notifyUserByEmail(req.user._id, {
      subject: `Booking confirmed: ${listing.title}`,
      heading: "Your stay is confirmed",
      bodyText: `Your instant booking at ${listing.title} for ${checkIn} to ${checkOut} is confirmed. Total: ₹${total}.`,
      actionUrl: receiptUrl,
      actionLabel: "View receipt",
    });
    return flashBack(req, res, "/trips", "success", "Instant booking confirmed! Check My Trips for your stay details.");
  }

  pushRealtimeNotification(listing.owner, {
    bookingId: createdBookingId,
    listingTitle: listing.title,
    message: "A guest requested a stay.",
    role: "host",
    at: now.toISOString(),
  });
  notifyUserByEmail(listing.owner, {
    subject: `New booking request: ${listing.title}`,
    heading: "New stay request",
    bodyText: `${req.user.username} requested ${listing.title} for ${checkIn} to ${checkOut} (${guests} guests).${cleanMessage ? `\n\nMessage: "${cleanMessage}"` : ""}`,
    actionUrl: `${baseUrl}/hosting/bookings`,
    actionLabel: "Review request",
  });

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
  const booking = await Booking.findOne(filter).select("listing listingTitle status host guest checkIn checkOut total cancellationPolicy");
  if (!booking) throw new ExpressError(404, "Booking not found");
  if (await cancelIfListingRemoved(booking)) {
    return flashBack(req, res, path, "error", "This listing has been removed.");
  }

  let refundInfo = null;
  const now = new Date();
  let notificationMessage = message;
  const setFields = { status: to };
  if (action === "accept") {
    setFields.checkInCode = generateCheckInCode();
  }
  if (action === "cancel" || action === "cancelTrip") {
    refundInfo = calculateRefund(booking, role, now);
    setFields.refundAmount = refundInfo.refundAmount;
    setFields.refundPercentage = refundInfo.refundPercentage;
    notificationMessage = `${message} (${refundInfo.refundPercentage}% refund: ₹${refundInfo.refundAmount.toLocaleString("en-IN")})`;
  }

  try {
    const timing = from === "pending"
      ? { checkIn: { $gte: todayKey(now) }, createdAt: { $gt: new Date(+now - RESPONSE_WINDOW) } }
      : { checkIn: { $gt: todayKey(now) } };
    const updated = await Booking.findOneAndUpdate(
      { ...filter, ...timing, status: from },
      {
        $set: setFields,
        $push: {
          notifications: { audience: role === "host" ? "guest" : "host", message: notificationMessage, at: now },
          statusHistory: { from, to, actor: req.user._id, actorRole: role, note: notificationMessage, at: now },
        },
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

  const baseUrl = `${req.protocol}://${req.get("host")}`;
  const recipientId = role === "host" ? booking.guest : booking.host;
  const recipientPath = role === "host" ? "/trips" : "/hosting/bookings";
  if (action !== "withdraw") {
    pushRealtimeNotification(recipientId, {
      bookingId: String(booking._id),
      listingTitle: booking.listingTitle,
      message: notificationMessage,
      role: role === "host" ? "guest" : "host",
      at: now.toISOString(),
    });
    const isConfirmedEmail = action === "accept";
    const receiptUrl = `${baseUrl}/bookings/${booking._id}/receipt`;
    notifyUserByEmail(recipientId, {
      subject: `Booking update: ${booking.listingTitle}`,
      heading: `Booking ${to}`,
      bodyText: `${notificationMessage}\nStay: ${booking.listingTitle} (${booking.checkIn} to ${booking.checkOut}).${isConfirmedEmail ? `\n\nView or download your receipt: ${receiptUrl}` : ""}`,
      actionUrl: isConfirmedEmail ? receiptUrl : `${baseUrl}${recipientPath}`,
      actionLabel: isConfirmedEmail ? "View receipt" : (role === "host" ? "View My Trips" : "Manage bookings"),
    });
  } else {
    pushRealtimeNotification(recipientId, {
      bookingId: String(booking._id),
      listingTitle: booking.listingTitle,
      message: notificationMessage,
      role: "host",
      at: now.toISOString(),
    });
  }

  const flashMsg = refundInfo
    ? `Booking cancelled (${refundInfo.refundPercentage}% refund: ₹${refundInfo.refundAmount.toLocaleString("en-IN")}).`
    : `Booking ${to}.`;
  return flashBack(req, res, path, "success", flashMsg);
};

module.exports.addMessage = async (req, res) => {
  const { bookingId } = req.params;
  if (!mongoose.isObjectIdOrHexString(bookingId)) throw new ExpressError(404, "Booking not found");

  const rawBody = typeof req.body?.message === "string" ? req.body.message.trim() : "";
  const booking = await Booking.findOne({
    _id: bookingId,
    kind: { $ne: "block" },
    $or: [{ host: req.user._id }, { guest: req.user._id }],
  }).select("listingTitle host guest status messages");
  if (!booking) throw new ExpressError(404, "Booking not found");

  const role = booking.host.equals(req.user._id) ? "host" : "guest";
  const path = `${role === "host" ? "/hosting/bookings" : "/trips"}#booking-${booking._id}`;

  if (!["pending", "confirmed"].includes(booking.status)) {
    return flashBack(req, res, path, "error", "Messaging is closed for this booking.");
  }
  if (!rawBody || rawBody.length > 1000) {
    return flashBack(req, res, path, "error", "Enter a message between 1 and 1,000 characters.");
  }
  if ((booking.messages?.length || 0) >= 200) {
    return flashBack(req, res, path, "error", "This conversation has reached the 200-message limit.");
  }

  const now = new Date();
  const senderName = req.user.fullName || req.user.username;
  const recipientRole = role === "host" ? "guest" : "host";
  const recipientId = role === "host" ? booking.guest : booking.host;
  const recipientPath = `${role === "host" ? "/trips" : "/hosting/bookings"}#booking-${booking._id}`;
  const preview = rawBody.length > 160 ? `${rawBody.slice(0, 157)}...` : rawBody;

  await Booking.updateOne(
    { _id: booking._id },
    {
      $push: {
        messages: {
          sender: req.user._id,
          senderRole: role,
          senderName,
          body: rawBody,
          at: now,
        },
        notifications: {
          audience: recipientRole,
          message: `${senderName} sent a message about your stay.`,
          at: now,
        },
      },
    }
  );

  const messagePayload = {
    bookingId: String(booking._id),
    listingTitle: booking.listingTitle,
    senderRole: role,
    senderName,
    body: rawBody,
    at: now.toISOString(),
  };
  emitToUser(recipientId, "booking:message", { ...messagePayload, isSelf: false });
  emitToUser(req.user._id, "booking:message", { ...messagePayload, isSelf: true });
  pushRealtimeNotification(recipientId, {
    bookingId: String(booking._id),
    listingTitle: booking.listingTitle,
    message: `${senderName} sent a message about your stay.`,
    role: recipientRole,
    at: now.toISOString(),
  });

  const baseUrl = `${req.protocol}://${req.get("host")}`;
  notifyUserByEmail(recipientId, {
    subject: `New message: ${booking.listingTitle}`,
    heading: `Message from ${senderName}`,
    bodyText: `"${preview}"\n\nStay: ${booking.listingTitle}`,
    actionUrl: `${baseUrl}${recipientPath}`,
    actionLabel: "Reply to message",
  });

  return flashBack(req, res, path, "success", "Message sent.");
};

async function loadReceiptData(bookingId, userId, req) {
  if (!mongoose.isObjectIdOrHexString(bookingId)) {
    throw new ExpressError(404, "Booking not found");
  }

  const booking = await Booking.findOne({
    _id: bookingId,
    kind: { $ne: "block" },
    $or: [{ host: userId }, { guest: userId }],
  })
    .select("+checkInCode")
    .populate("listing", "title location country checkInTime checkOutTime +privateAddress")
    .populate("host", "username fullName")
    .populate("guest", "username fullName")
    .lean();

  if (!booking) {
    throw new ExpressError(404, "Booking not found");
  }

  const isEligible =
    booking.status === "confirmed"
    || booking.status === "completed"
    || (booking.status === "cancelled" && booking.refundAmount != null);
  if (!isEligible) {
    throw new ExpressError(403, "Receipts are available only for confirmed, completed, or cancelled stays.");
  }

  const isHost = booking.host?._id
    ? booking.host._id.equals(userId)
    : String(booking.host) === String(userId);
  const today = todayKey();
  const dateFmt = new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
  const issuedDate = booking.createdAt ? new Date(booking.createdAt) : new Date();
  const nights = booking.bookedNights?.length
    || Math.max(1, Math.round((Date.parse(`${booking.checkOut}T00:00:00Z`) - Date.parse(`${booking.checkIn}T00:00:00Z`)) / 86400000));
  const subtotal = booking.subtotal ?? (Number(booking.nightlyRate || 0) * nights);
  const cleaningFee = booking.cleaningFee ?? 0;
  const policyLabels = {
    flexible: "Flexible (100% refund up to 1 day before)",
    moderate: "Moderate (100% up to 5 days, 50% up to 1 day)",
    strict: "Strict (100% up to 14 days, 50% up to 7 days)",
  };
  const statusLabels = {
    confirmed: "Confirmed",
    completed: "Completed",
    cancelled: "Cancelled",
  };
  const locationLabel = [booking.listing?.location, booking.listing?.country].filter(Boolean).join(", ");
  const propertyAddress = booking.status === "confirmed" && booking.checkOut > today && booking.listing?.privateAddress
    ? booking.listing.privateAddress
    : "";

  const receipt = {
    bookingId: String(booking._id),
    reference: `WL-${String(booking._id).slice(-8).toUpperCase()}`,
    isHost,
    status: booking.status,
    statusLabel: statusLabels[booking.status] || booking.status,
    issuedAt: issuedDate,
    issuedAtLabel: dateFmt.format(issuedDate),
    listingId: booking.listing?._id ? String(booking.listing._id) : null,
    listingTitle: booking.listing?.title || booking.listingTitle,
    locationLabel,
    propertyAddress,
    checkIn: booking.checkIn,
    checkOut: booking.checkOut,
    checkInLabel: dateFmt.format(new Date(`${booking.checkIn}T00:00:00Z`)),
    checkOutLabel: dateFmt.format(new Date(`${booking.checkOut}T00:00:00Z`)),
    checkInTime: booking.listing?.checkInTime || "14:00",
    checkOutTime: booking.listing?.checkOutTime || "11:00",
    guests: booking.guests,
    nights,
    nightlyRate: booking.nightlyRate,
    subtotal,
    cleaningFee,
    estimatedTax: booking.estimatedTax ?? null,
    total: booking.total,
    refundAmount: booking.refundAmount ?? null,
    refundPercentage: booking.refundPercentage ?? null,
    cancellationPolicy: booking.cancellationPolicy || "flexible",
    cancellationPolicyLabel: policyLabels[booking.cancellationPolicy] || policyLabels.flexible,
    guestName: booking.guest?.fullName || booking.guest?.username || "Guest",
    guestUsername: booking.guest?.username || "guest",
    hostName: booking.host?.fullName || booking.host?.username || "Host",
    hostUsername: booking.host?.username || "host",
    checkInCode: !isHost && booking.status === "confirmed" ? (booking.checkInCode || null) : null,
    checkedInAt: booking.checkedInAt ? new Date(booking.checkedInAt) : null,
    statusHistory: Array.isArray(booking.statusHistory) ? booking.statusHistory : [],
  };

  const baseUrl = req
    ? (process.env.APP_URL?.trim().replace(/\/+$/, "") || `${req.protocol}://${req.get("host")}`)
    : "";
  receipt.signature = signReceipt(receipt);
  receipt.verifyUrl = `${baseUrl}/receipts/verify/${receipt.bookingId}?sig=${receipt.signature}`;

  return receipt;
}

module.exports.verifyCheckIn = async (req, res) => {
  const { bookingId } = req.params;
  if (!mongoose.isObjectIdOrHexString(bookingId)) throw new ExpressError(404, "Booking not found");
  const path = `/hosting/bookings#booking-${bookingId}`;

  const rawCode = typeof req.body?.checkInCode === "string" ? req.body.checkInCode.replace(/\s+/g, "") : "";
  if (!/^\d{6}$/.test(rawCode)) {
    return flashBack(req, res, path, "error", "Enter the guest's 6-digit check-in code.");
  }

  const booking = await Booking.findOne({
    _id: bookingId,
    host: req.user._id,
    kind: { $ne: "block" },
  }).select("+checkInCode listingTitle guest status checkIn checkOut checkedInAt");

  if (!booking) throw new ExpressError(404, "Booking not found");
  if (booking.status !== "confirmed") {
    return flashBack(req, res, path, "error", "Only confirmed bookings can be checked in.");
  }
  if (booking.checkedInAt) {
    return flashBack(req, res, path, "success", "This guest is already checked in.");
  }
  const today = todayKey();
  if (booking.checkIn > today) {
    return flashBack(req, res, path, "error", `Check-in verification opens on the check-in date (${booking.checkIn}).`);
  }
  if (booking.checkOut <= today) {
    return flashBack(req, res, path, "error", "This stay has already ended.");
  }
  if (!booking.checkInCode || !timingSafeEqualStr(booking.checkInCode, rawCode)) {
    return flashBack(req, res, path, "error", "Invalid check-in code. Ask the guest to confirm their 6-digit PIN from My Trips or their receipt.");
  }

  const now = new Date();
  const updated = await Booking.findOneAndUpdate(
    { _id: booking._id, host: req.user._id, status: "confirmed", checkedInAt: null },
    {
      $set: { checkedInAt: now, checkedInBy: req.user._id },
      $push: {
        notifications: { audience: "guest", message: "Your host verified your check-in code. Enjoy your stay!", at: now },
        statusHistory: { from: "confirmed", to: "checked_in", actor: req.user._id, actorRole: "host", note: "Guest check-in code verified", at: now },
      },
    },
    { new: true }
  );
  if (!updated) {
    return flashBack(req, res, path, "error", "Could not complete check-in verification.");
  }

  pushRealtimeNotification(booking.guest, {
    bookingId: String(booking._id),
    listingTitle: booking.listingTitle,
    message: "Your host verified your check-in code. Enjoy your stay!",
    role: "guest",
    at: now.toISOString(),
  });

  return flashBack(req, res, path, "success", "Guest check-in verified!");
};

module.exports.receipt = async (req, res) => {
  const receipt = await loadReceiptData(req.params.bookingId, req.user._id, req);
  const qrDataUrl = await generateQrDataUrl(receipt.verifyUrl);
  res.render("bookings/receipt.ejs", { receipt, qrDataUrl });
};

module.exports.receiptPdf = async (req, res) => {
  const receipt = await loadReceiptData(req.params.bookingId, req.user._id, req);
  const qrBuffer = await generateQrBuffer(receipt.verifyUrl);
  streamReceiptPdf(res, receipt, { qrBuffer });
};

module.exports.verifyReceipt = async (req, res) => {
  const { bookingId } = req.params;
  const sig = typeof req.query?.sig === "string" ? req.query.sig.trim() : "";

  if (!mongoose.isObjectIdOrHexString(bookingId) || !sig) {
    return res.status(400).render("bookings/verify.ejs", {
      verified: false,
      reason: "Missing or invalid receipt verification parameters.",
      summary: null,
    });
  }

  const booking = await Booking.findOne({ _id: bookingId, kind: { $ne: "block" } })
    .populate("listing", "title location country")
    .lean();

  if (!booking) {
    return res.status(404).render("bookings/verify.ejs", {
      verified: false,
      reason: "No matching booking record was found.",
      summary: null,
    });
  }

  const valid = verifyReceiptSignature(booking, sig);
  if (!valid) {
    return res.status(400).render("bookings/verify.ejs", {
      verified: false,
      reason: "The receipt signature does not match our records. It may have been altered or outdated after a status change.",
      summary: null,
    });
  }

  const dateFmt = new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
  const nights = booking.bookedNights?.length
    || Math.max(1, Math.round((Date.parse(`${booking.checkOut}T00:00:00Z`) - Date.parse(`${booking.checkIn}T00:00:00Z`)) / 86400000));

  return res.render("bookings/verify.ejs", {
    verified: true,
    reason: "",
    summary: {
      reference: `WL-${String(booking._id).slice(-8).toUpperCase()}`,
      status: booking.status,
      listingTitle: booking.listing?.title || booking.listingTitle,
      locationLabel: [booking.listing?.location, booking.listing?.country].filter(Boolean).join(", "),
      checkInLabel: dateFmt.format(new Date(`${booking.checkIn}T00:00:00Z`)),
      checkOutLabel: dateFmt.format(new Date(`${booking.checkOut}T00:00:00Z`)),
      nights,
      guests: booking.guests,
      total: booking.total,
      checkedIn: Boolean(booking.checkedInAt),
      issuedAtLabel: dateFmt.format(new Date(booking.createdAt || Date.now())),
      signaturePreview: sig.slice(0, 12).toUpperCase(),
    },
  });
};

module.exports.today = todayKey;
module.exports.maxNights = MAX_NIGHTS;
