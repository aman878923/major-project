const mongoose = require("mongoose");
const Conversation = require("../models/conversation");
const Listing = require("../models/listing");
const User = require("../models/user");
const ExpressError = require("../utils/ExpressError");
const { sendBookingNotificationEmail } = require("../utils/mailer");
const { countUnreadMessages } = require("../utils/conversations");
const { emitToUser } = require("../utils/socket");

const MAX_MESSAGE_LENGTH = 1000;
const MAX_MESSAGES_PER_CONVERSATION = 200;

function flashBack(req, res, path, type, message) {
  req.flash(type, message);
  return res.redirect(303, path);
}

function makePreview(text) {
  return text.length > 120 ? `${text.slice(0, 117)}...` : text;
}

function pushUnreadMessagesCount(userId, extra = {}) {
  if (!userId) return;
  countUnreadMessages(userId)
    .then((unreadCount) => {
      emitToUser(userId, "messages:updated", { unreadCount, ...extra });
    })
    .catch((err) => {
      console.warn("Realtime message badge emit failed:", err.message);
    });
}

function notifyByEmail(userId, payload) {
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
      console.warn("Inquiry email notification failed:", err.message);
    });
}

module.exports.inbox = async (req, res) => {
  const userId = req.user._id;
  const rawConversations = await Conversation.find({
    $or: [{ host: userId }, { guest: userId }],
  })
    .sort({ lastMessageAt: -1 })
    .limit(100)
    .populate("listing", "title image")
    .populate("host", "username fullName avatar")
    .populate("guest", "username fullName avatar")
    .lean();

  const conversations = rawConversations.map((conv) => {
    const isHost = conv.host?._id ? conv.host._id.equals(userId) : String(conv.host) === String(userId);
    const lastRead = isHost ? conv.hostLastReadAt : conv.guestLastReadAt;
    const isUnread = Boolean(conv.lastMessageAt && (!lastRead || new Date(conv.lastMessageAt) > new Date(lastRead)));
    return {
      ...conv,
      role: isHost ? "host" : "guest",
      counterparty: isHost ? conv.guest : conv.host,
      isUnread,
    };
  });

  res.render("messages/index.ejs", { conversations });
};

module.exports.show = async (req, res) => {
  const { conversationId } = req.params;
  if (!mongoose.isObjectIdOrHexString(conversationId)) {
    throw new ExpressError(404, "Conversation not found");
  }

  const userId = req.user._id;
  const conversation = await Conversation.findOne({
    _id: conversationId,
    $or: [{ host: userId }, { guest: userId }],
  })
    .populate("listing", "title image location country price status")
    .populate("host", "username fullName avatar")
    .populate("guest", "username fullName avatar")
    .lean();

  if (!conversation) {
    throw new ExpressError(404, "Conversation not found");
  }

  const isHost = conversation.host?._id
    ? conversation.host._id.equals(userId)
    : String(conversation.host) === String(userId);
  const myRole = isHost ? "host" : "guest";
  const counterparty = isHost ? conversation.guest : conversation.host;
  const readField = isHost ? "hostLastReadAt" : "guestLastReadAt";

  await Conversation.updateOne(
    { _id: conversation._id },
    { $set: { [readField]: new Date() } }
  );

  const freshUnread = await countUnreadMessages(userId);
  res.locals.unreadMessages = freshUnread;
  emitToUser(userId, "messages:updated", { unreadCount: freshUnread, conversationId: String(conversation._id), cleared: true });

  res.render("messages/show.ejs", {
    conversation,
    myRole,
    counterparty,
    bookingToken: req.session.bookingToken,
  });
};

module.exports.start = async (req, res) => {
  const { id } = req.params;
  if (!mongoose.isObjectIdOrHexString(id)) {
    throw new ExpressError(404, "Listing not found");
  }

  const listing = await Listing.findOne({ _id: id, status: { $nin: ["draft", "paused"] } })
    .select("title owner");
  if (!listing) {
    throw new ExpressError(404, "Listing not found");
  }

  const listingPath = `/listings/${id}#meetYourHost`;
  if (!listing.owner || listing.owner.equals(req.user._id)) {
    return flashBack(req, res, listingPath, "error", "You cannot message yourself about your own listing.");
  }

  const rawBody = typeof req.body?.message === "string" ? req.body.message.trim() : "";
  if (!rawBody || rawBody.length > MAX_MESSAGE_LENGTH) {
    return flashBack(req, res, listingPath, "error", "Enter a message between 1 and 1,000 characters.");
  }

  const now = new Date();
  const senderName = req.user.fullName || req.user.username;
  const preview = makePreview(rawBody);
  const newMsg = {
    sender: req.user._id,
    senderRole: "guest",
    senderName,
    body: rawBody,
    at: now,
  };

  let conversation = await Conversation.findOne({ listing: listing._id, guest: req.user._id })
    .select("_id messages");

  if (conversation) {
    if ((conversation.messages?.length || 0) >= MAX_MESSAGES_PER_CONVERSATION) {
      return flashBack(req, res, `/messages/${conversation._id}`, "error", "This conversation has reached the 200-message limit.");
    }
    await Conversation.updateOne(
      { _id: conversation._id },
      {
        $push: { messages: newMsg },
        $set: {
          lastMessageAt: now,
          lastMessagePreview: preview,
          guestLastReadAt: now,
        },
      }
    );
  } else {
    try {
      conversation = await Conversation.create({
        listing: listing._id,
        listingTitle: listing.title,
        host: listing.owner,
        guest: req.user._id,
        messages: [newMsg],
        lastMessageAt: now,
        lastMessagePreview: preview,
        guestLastReadAt: now,
        hostLastReadAt: null,
      });
    } catch (err) {
      if (err.code !== 11000) throw err;
      conversation = await Conversation.findOneAndUpdate(
        { listing: listing._id, guest: req.user._id },
        {
          $push: { messages: newMsg },
          $set: {
            lastMessageAt: now,
            lastMessagePreview: preview,
            guestLastReadAt: now,
          },
        },
        { new: true }
      );
    }
  }

  const conversationId = String(conversation._id);
  const payload = {
    conversationId,
    listingTitle: listing.title,
    senderRole: "guest",
    senderName,
    body: rawBody,
    at: now.toISOString(),
  };
  emitToUser(listing.owner, "inquiry:message", { ...payload, isSelf: false });
  emitToUser(req.user._id, "inquiry:message", { ...payload, isSelf: true });
  pushUnreadMessagesCount(listing.owner, {
    conversationId,
    listingTitle: listing.title,
    senderName,
    preview,
  });

  const baseUrl = `${req.protocol}://${req.get("host")}`;
  notifyByEmail(listing.owner, {
    subject: `New inquiry: ${listing.title}`,
    heading: `Question from ${senderName}`,
    bodyText: `"${preview}"\n\nListing: ${listing.title}`,
    actionUrl: `${baseUrl}/messages/${conversationId}`,
    actionLabel: "Reply in Messages",
  });

  return flashBack(req, res, `/messages/${conversationId}`, "success", "Message sent to the host.");
};

module.exports.reply = async (req, res) => {
  const { conversationId } = req.params;
  if (!mongoose.isObjectIdOrHexString(conversationId)) {
    throw new ExpressError(404, "Conversation not found");
  }

  const userId = req.user._id;
  const conversation = await Conversation.findOne({
    _id: conversationId,
    $or: [{ host: userId }, { guest: userId }],
  }).select("listingTitle host guest messages");

  if (!conversation) {
    throw new ExpressError(404, "Conversation not found");
  }

  const path = `/messages/${conversation._id}`;
  const rawBody = typeof req.body?.message === "string" ? req.body.message.trim() : "";
  if (!rawBody || rawBody.length > MAX_MESSAGE_LENGTH) {
    return flashBack(req, res, path, "error", "Enter a message between 1 and 1,000 characters.");
  }
  if ((conversation.messages?.length || 0) >= MAX_MESSAGES_PER_CONVERSATION) {
    return flashBack(req, res, path, "error", "This conversation has reached the 200-message limit.");
  }

  const isHost = conversation.host.equals(userId);
  const role = isHost ? "host" : "guest";
  const recipientId = isHost ? conversation.guest : conversation.host;
  const readField = isHost ? "hostLastReadAt" : "guestLastReadAt";
  const senderName = req.user.fullName || req.user.username;
  const preview = makePreview(rawBody);
  const now = new Date();

  await Conversation.updateOne(
    { _id: conversation._id },
    {
      $push: {
        messages: {
          sender: userId,
          senderRole: role,
          senderName,
          body: rawBody,
          at: now,
        },
      },
      $set: {
        lastMessageAt: now,
        lastMessagePreview: preview,
        [readField]: now,
      },
    }
  );

  const payload = {
    conversationId: String(conversation._id),
    listingTitle: conversation.listingTitle,
    senderRole: role,
    senderName,
    body: rawBody,
    at: now.toISOString(),
  };
  emitToUser(recipientId, "inquiry:message", { ...payload, isSelf: false });
  emitToUser(userId, "inquiry:message", { ...payload, isSelf: true });
  pushUnreadMessagesCount(recipientId, {
    conversationId: String(conversation._id),
    listingTitle: conversation.listingTitle,
    senderName,
    preview,
  });

  const baseUrl = `${req.protocol}://${req.get("host")}`;
  notifyByEmail(recipientId, {
    subject: `New message: ${conversation.listingTitle}`,
    heading: `Message from ${senderName}`,
    bodyText: `"${preview}"\n\nListing: ${conversation.listingTitle}`,
    actionUrl: `${baseUrl}${path}`,
    actionLabel: "Reply in Messages",
  });

  return flashBack(req, res, path, "success", "Message sent.");
};
