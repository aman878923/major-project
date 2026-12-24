(function () {
  if (typeof window.io !== "function") return;

  const socket = window.io({
    transports: ["websocket", "polling"],
  });

  function formatBadgeCount(count) {
    const num = Math.max(0, Number(count) || 0);
    return num > 99 ? "99+" : String(num);
  }

  function syncTotalDotBadge() {
    const totalBadge = document.querySelector('[data-notif-badge="total"]');
    if (!totalBadge) return;
    const notifs = Math.max(0, Number(totalBadge.dataset.notifCount) || 0);
    const msgs = Math.max(0, Number(totalBadge.dataset.msgCountTotal) || 0);
    const total = notifs + msgs;
    totalBadge.textContent = formatBadgeCount(total);
    totalBadge.hidden = total === 0;
    totalBadge.setAttribute("aria-label", `${total} unread updates`);
  }

  function updateNotificationBadges(count) {
    const num = Math.max(0, Number(count) || 0);
    const label = formatBadgeCount(num);
    const menuBadge = document.querySelector('[data-notif-badge="menu"]');
    if (menuBadge) {
      menuBadge.textContent = label;
      menuBadge.hidden = num === 0;
    }
    const totalBadge = document.querySelector('[data-notif-badge="total"]');
    if (totalBadge) {
      totalBadge.dataset.notifCount = String(num);
      syncTotalDotBadge();
    }
  }

  function updateMessageBadges(count) {
    const num = Math.max(0, Number(count) || 0);
    const label = formatBadgeCount(num);
    const menuBadge = document.querySelector('[data-msg-badge="menu"]');
    if (menuBadge) {
      menuBadge.textContent = label;
      menuBadge.hidden = num === 0;
    }
    const totalBadge = document.querySelector('[data-notif-badge="total"]');
    if (totalBadge) {
      totalBadge.dataset.msgCountTotal = String(num);
      syncTotalDotBadge();
    }
  }

  function showLiveToast({ title, body, href }) {
    let container = document.getElementById("realtimeToastContainer");
    if (!container) {
      container = document.createElement("div");
      container.id = "realtimeToastContainer";
      container.className = "realtime-toast-container";
      container.setAttribute("aria-live", "polite");
      document.body.appendChild(container);
    }

    const toast = document.createElement("a");
    toast.className = "realtime-toast";
    toast.href = href || "/booking-notifications";

    const heading = document.createElement("strong");
    heading.className = "d-block small";
    heading.textContent = title || "New update";

    const text = document.createElement("span");
    text.className = "x-small text-muted d-block text-truncate";
    text.textContent = body || "";

    toast.appendChild(heading);
    if (body) toast.appendChild(text);
    container.appendChild(toast);

    window.setTimeout(() => {
      toast.remove();
      if (!container.children.length) container.remove();
    }, 5500);
  }

  function createMessageBubble(payload, isMine, align) {
    const bubble = document.createElement("div");
    bubble.className = `booking-msg-bubble ${isMine ? "booking-msg-mine" : "booking-msg-theirs"}${align ? (isMine ? " align-self-end" : " align-self-start") : ""}`;
    if (align) bubble.style.maxWidth = "82%";

    const meta = document.createElement("div");
    meta.className = "x-small text-muted mb-1 d-flex justify-content-between gap-3";

    const senderEl = document.createElement("strong");
    senderEl.className = "text-body";
    senderEl.textContent = isMine ? "You" : (payload.senderName || payload.senderRole);

    meta.appendChild(senderEl);
    if (payload.at) {
      const timeEl = document.createElement("time");
      timeEl.dateTime = payload.at;
      timeEl.textContent = new Date(payload.at).toLocaleString("en-IN", {
        dateStyle: "short",
        timeStyle: "short",
      });
      meta.appendChild(timeEl);
    }

    const bodyEl = document.createElement("p");
    bodyEl.className = "mb-0";
    bodyEl.style.whiteSpace = "pre-line";
    bodyEl.textContent = payload.body || "";

    bubble.appendChild(meta);
    bubble.appendChild(bodyEl);
    return bubble;
  }

  function appendMessageToThread(payload) {
    const bookingsRoot = document.querySelector("[data-bookings-role]");
    if (!bookingsRoot || !payload?.bookingId) return false;

    const card = document.getElementById(`booking-${payload.bookingId}`);
    if (!card) return false;

    const list = card.querySelector(".booking-thread-list");
    if (!list) return false;

    const emptyNotice = list.querySelector("[data-empty-thread]");
    if (emptyNotice) emptyNotice.remove();

    const myRole = bookingsRoot.dataset.bookingsRole;
    list.appendChild(createMessageBubble(payload, payload.senderRole === myRole, false));
    list.scrollTop = list.scrollHeight;

    const countBadge = card.querySelector("[data-msg-count]");
    if (countBadge) {
      countBadge.textContent = String((Number(countBadge.textContent) || 0) + 1);
    }

    const details = card.querySelector(".booking-thread-box");
    if (details) details.open = true;

    return true;
  }

  function appendInquiryMessage(payload) {
    const convRoot = document.querySelector("[data-conversation-id]");
    if (!convRoot || !payload?.conversationId) return false;
    if (convRoot.dataset.conversationId !== payload.conversationId) return false;

    const list = document.getElementById("inquiryThreadList");
    if (!list) return false;

    const emptyNotice = list.querySelector("[data-empty-inquiry]");
    if (emptyNotice) emptyNotice.remove();

    const myRole = convRoot.dataset.conversationRole;
    list.appendChild(createMessageBubble(payload, payload.senderRole === myRole, true));
    list.scrollTop = list.scrollHeight;
    return true;
  }

  socket.on("notifications:updated", (payload) => {
    if (!payload) return;
    if (typeof payload.unreadCount === "number") {
      updateNotificationBadges(payload.unreadCount);
    }

    const liveBanner = document.getElementById("liveNotifBanner");
    if (liveBanner && !payload.cleared && payload.unreadCount > 0) {
      liveBanner.hidden = false;
    }

    const isMessageNotice = typeof payload.message === "string" && payload.message.endsWith("sent a message about your stay.");
    if (!payload.cleared && payload.message && !isMessageNotice && !document.getElementById(`booking-${payload.bookingId}`)) {
      const targetPath = payload.role === "host" ? "/hosting/bookings" : "/trips";
      showLiveToast({
        title: payload.listingTitle || "Booking update",
        body: payload.message,
        href: payload.bookingId ? `${targetPath}#booking-${payload.bookingId}` : "/booking-notifications",
      });
    }
  });

  socket.on("booking:message", (payload) => {
    if (!payload) return;
    const inserted = appendMessageToThread(payload);
    if (!inserted && !payload.isSelf && payload.body) {
      const targetPath = payload.senderRole === "host" ? "/trips" : "/hosting/bookings";
      showLiveToast({
        title: `Message from ${payload.senderName || payload.senderRole}`,
        body: payload.body,
        href: payload.bookingId ? `${targetPath}#booking-${payload.bookingId}` : "/booking-notifications",
      });
    }
  });

  socket.on("messages:updated", (payload) => {
    if (!payload) return;
    if (typeof payload.unreadCount === "number") {
      updateMessageBadges(payload.unreadCount);
    }
  });

  socket.on("inquiry:message", (payload) => {
    if (!payload) return;
    const inserted = appendInquiryMessage(payload);
    if (!inserted && !payload.isSelf && payload.body) {
      showLiveToast({
        title: `${payload.senderName || payload.senderRole} · ${payload.listingTitle || "Inquiry"}`,
        body: payload.body,
        href: payload.conversationId ? `/messages/${payload.conversationId}` : "/messages",
      });
    }
  });
})();
