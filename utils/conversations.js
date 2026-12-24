const Conversation = require("../models/conversation");

async function countUnreadMessages(userId) {
  if (!userId) return 0;
  return Conversation.countDocuments({
    $or: [
      {
        host: userId,
        $expr: {
          $gt: ["$lastMessageAt", { $ifNull: ["$hostLastReadAt", new Date(0)] }],
        },
      },
      {
        guest: userId,
        $expr: {
          $gt: ["$lastMessageAt", { $ifNull: ["$guestLastReadAt", new Date(0)] }],
        },
      },
    ],
  });
}

module.exports = { countUnreadMessages };
