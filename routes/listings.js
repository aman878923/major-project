const express = require("express");
const router = express.Router({ mergeParams: true });
const listingsController = require("../controllers/listing.js");
const { isLoggedin, isOwner } = require("../middleware.js");
const WrapAsync = require("../utils/WrapAsync");
const multer = require("multer");
const { storage } = require("../cloudConfig.js");
const { rateLimit } = require("express-rate-limit");
const { MAX_PHOTOS } = require("../utils/listingPhotos");
const searchPlaces = require("../controllers/placeSearch");


const upload = multer({ storage, limits: { fileSize: 8 * 1024 * 1024, files: MAX_PHOTOS } });
// Index route
router.route("/").get(WrapAsync(listingsController.index)).post(
  isLoggedin,

  upload.array("image", MAX_PHOTOS),
  WrapAsync(listingsController.create)
);
// Keep existing search links working through the browse handler.
router.get("/search", WrapAsync(listingsController.index));
router.get("/price-estimate", listingsController.quote);
router.get("/places", isLoggedin, rateLimit({ windowMs: 60_000, limit: 20 }), WrapAsync(searchPlaces));
router.post("/ai-search", rateLimit({
  windowMs: 60_000,
  limit: 5,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  handler: (_req, res) => res.status(429).render("error.ejs", {
    err: { message: "Too many AI searches. Wait a minute and try again." },
  }),
}), WrapAsync(listingsController.aiSearch));
// New route
router.get("/new", isLoggedin, listingsController.renderNewForm);
router.get("/mine", isLoggedin, WrapAsync(listingsController.mine));
router.post("/draft-copy", isLoggedin, rateLimit({ windowMs: 60_000, limit: 5 }), WrapAsync(listingsController.draftCopy));
router.get("/:id/preview", isLoggedin, WrapAsync(isOwner), WrapAsync(listingsController.preview));

// Show, Update, and Delete routes
router
  .route("/:id")
  .get(WrapAsync(listingsController.show))
  .put(
    isLoggedin,
    WrapAsync(isOwner),
    upload.array("image", MAX_PHOTOS),
    WrapAsync(listingsController.update)
  )
  .delete(isLoggedin, WrapAsync(isOwner), WrapAsync(listingsController.delete));

// Edit route
router.get(
  "/:id/edit",
  isLoggedin,
  WrapAsync(isOwner),
  WrapAsync(listingsController.renderEditForm)
);

module.exports = router;
