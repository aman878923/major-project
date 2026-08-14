const mongoose = require("mongoose");
const path = require("path");
require("dotenv").config({ path: path.join(__dirname, "../.env") });

const initData = require("./data.js");
const Listing = require("../models/listing.js");
const User = require("../models/user.js");
const Review = require("../models/review.js");

const primaryUrl = process.env.ATLASPASSWORD;
const localUrl = "mongodb://127.0.0.1:27017/wanderlust";

async function connectToMongo() {
  if (primaryUrl) {
    try {
      console.log("Attempting connection to MongoDB Atlas...");
      await mongoose.connect(primaryUrl, { serverSelectionTimeoutMS: 5000 });
      console.log(" Connected to MongoDB Atlas successfully.");
      return;
    } catch (err) {
      console.warn("⚠️  Could not connect to MongoDB Atlas (Check IP Whitelist in MongoDB Atlas):", err.message);
      console.log("Attempting fallback to local MongoDB instance...");
    }
  }

  try {
    await mongoose.connect(localUrl, { serverSelectionTimeoutMS: 5000 });
    console.log(" Connected to Local MongoDB (127.0.0.1:27017/wanderlust).");
  } catch (err) {
    throw new Error(
      "Could not connect to MongoDB Atlas or Local MongoDB.\n" +
      "If using MongoDB Atlas: Whitelist your current IP address (or 0.0.0.0/0) in Atlas Network Access settings:\n" +
      "👉 https://cloud.mongodb.com -> Network Access -> Add IP Address -> Allow Access from Anywhere."
    );
  }
}

async function seedDatabase() {
  try {
    await connectToMongo();

    // 1. Seed or Retrieve Demo Host User
    let demoHost = await User.findOne({ username: "demo_host" });
    if (!demoHost) {
      console.log("Creating demo host user: demo_host...");
      demoHost = await User.register(
        new User({
          username: "demo_host",
          email: "host@wanderlust.com",
        }),
        "wanderlust123"
      );
      console.log("Demo host created successfully (ID: " + demoHost._id + ")");
    } else {
      console.log("Found existing demo host user (ID: " + demoHost._id + ")");
    }

    // 2. Seed or Retrieve Demo Guest User (for reviews)
    let demoGuest = await User.findOne({ username: "traveler_alex" });
    if (!demoGuest) {
      console.log("Creating demo guest user: traveler_alex...");
      demoGuest = await User.register(
        new User({
          username: "traveler_alex",
          email: "alex@wanderlust.com",
        }),
        "wanderlust123"
      );
      console.log("Demo guest created successfully (ID: " + demoGuest._id + ")");
    } else {
      console.log("Found existing demo guest user (ID: " + demoGuest._id + ")");
    }

    // 3. Clear existing reviews & listings
    console.log("Clearing existing reviews and listings...");
    await Review.deleteMany({});
    await Listing.deleteMany({});

    // 4. Create sample reviews
    const sampleReviewsData = [
      {
        rating: 5,
        comment: "Absolutely breathtaking experience! The host was super hospitable and the location exceeded all our expectations.",
        author: demoGuest._id,
      },
      {
        rating: 5,
        comment: "Spotless, stunning view, and very comfortable amenities. Highly recommended for weekend getaways!",
        author: demoGuest._id,
      },
      {
        rating: 4,
        comment: "Great stay overall. Beautiful surroundings and very peaceful atmosphere.",
        author: demoGuest._id,
      },
    ];
    const createdReviews = await Review.insertMany(sampleReviewsData);
    console.log(`Created ${createdReviews.length} sample reviews.`);

    // 5. Prepare listings attached to demo host and sample reviews
    const preparedListings = initData.data.map((listing, index) => {
      // Attach reviews to first few listings
      const reviews = index < createdReviews.length ? [createdReviews[index]._id] : [];
      return {
        ...listing,
        owner: demoHost._id,
        reviews: reviews,
      };
    });

    // 6. Insert all sample listings
    const insertedListings = await Listing.insertMany(preparedListings);
    console.log(`Successfully seeded ${insertedListings.length} listings into Wanderlust!`);

    console.log("\n=======================================================");
    console.log("🎉 DATABASE SEEDING COMPLETED SUCCESSFULLY!");
    console.log("=======================================================");
    console.log("👤 Demo Host User:     username: 'demo_host'     | password: 'wanderlust123'");
    console.log("👤 Demo Guest User:    username: 'traveler_alex' | password: 'wanderlust123'");
    console.log(`🏡 Seeded Listings:    ${insertedListings.length} properties across 10 categories`);
    console.log("=======================================================\n");

  } catch (error) {
    console.error("\n❌ Seeding Error:\n", error.message);
  } finally {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.connection.close();
      console.log("Database connection closed.");
    }
  }
}

seedDatabase();
