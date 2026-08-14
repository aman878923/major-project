const sampleListings = [
  {
    title: "Cozy Beachfront Cottage",
    description:
      "Escape to this charming beachfront cottage for a relaxing getaway. Enjoy stunning ocean views and easy access to the beach.",
    image: {
      filename: "listingimage",
      url: "https://images.unsplash.com/photo-1552733407-5d5c46c3bb3b?ixlib=rb-4.0.3&auto=format&fit=crop&w=800&q=60",
    },
    price: 1500,
    location: "Malibu",
    country: "United States",
    category: ["beach", "trending"],
  },
  {
    title: "Modern Loft in Downtown",
    description:
      "Stay in the heart of the city in this stylish loft apartment. Perfect for urban explorers with skyline views!",
    image: {
      filename: "listingimage",
      url: "https://images.unsplash.com/photo-1501785888041-af3ef285b470?ixlib=rb-4.0.3&auto=format&fit=crop&w=800&q=60",
    },
    price: 1200,
    location: "New York City",
    country: "United States",
    category: ["iconic", "trending"],
  },
  {
    title: "Mountain Retreat Cabin",
    description:
      "Unplug and unwind in this peaceful mountain cabin. Surrounded by nature, it's a perfect place to recharge.",
    image: {
      filename: "listingimage",
      url: "https://images.unsplash.com/photo-1571896349842-33c89424de2d?ixlib=rb-4.0.3&auto=format&fit=crop&w=800&q=60",
    },
    price: 1000,
    location: "Aspen",
    country: "United States",
    category: ["mountain", "camping"],
  },
  {
    title: "Historic Villa in Tuscany",
    description:
      "Experience the charm of Tuscany in this beautifully restored villa. Explore the rolling hills and private vineyards.",
    image: {
      filename: "listingimage",
      url: "https://images.unsplash.com/photo-1566073771259-6a8506099945?ixlib=rb-4.0.3&auto=format&fit=crop&w=800&q=60",
    },
    price: 2500,
    location: "Florence",
    country: "Italy",
    category: ["castles", "farms", "trending"],
  },
  {
    title: "Secluded Treehouse Getaway",
    description:
      "Live among the treetops in this unique treehouse retreat. A true nature lover's paradise.",
    image: {
      filename: "listingimage",
      url: "https://images.unsplash.com/photo-1520250497591-112f2f40a3f4?ixlib=rb-4.0.3&auto=format&fit=crop&w=800&q=60",
    },
    price: 800,
    location: "Portland",
    country: "United States",
    category: ["camping", "trending"],
  },
  {
    title: "Beachfront Paradise Resort",
    description:
      "Step out of your door onto white sandy beaches with a private infinity pool and ocean sunset terrace.",
    image: {
      filename: "listingimage",
      url: "https://images.unsplash.com/photo-1571003123894-1f0594d2b5d9?ixlib=rb-4.0.3&auto=format&fit=crop&w=800&q=60",
    },
    price: 2000,
    location: "Cancun",
    country: "Mexico",
    category: ["beach", "pools", "trending"],
  },
  {
    title: "Rustic Lakeside Cabin & Houseboat",
    description:
      "Spend your days fishing and kayaking on the serene lake. Includes private dock and floating houseboat amenities.",
    image: {
      filename: "listingimage",
      url: "https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?ixlib=rb-4.0.3&auto=format&fit=crop&w=800&q=60",
    },
    price: 900,
    location: "Lake Tahoe",
    country: "United States",
    category: ["boats", "mountain"],
  },
  {
    title: "Luxury Penthouse with City Views",
    description:
      "Indulge in luxury living with panoramic city views and rooftop jacuzzi from this stunning penthouse apartment.",
    image: {
      filename: "listingimage",
      url: "https://images.unsplash.com/photo-1622396481328-9b1b78cdd9fd?ixlib=rb-4.0.3&auto=format&fit=crop&w=800&q=60",
    },
    price: 3500,
    location: "Los Angeles",
    country: "United States",
    category: ["iconic", "pools", "trending"],
  },
  {
    title: "Ski-In/Ski-Out Alpine Chalet",
    description:
      "Hit the powdery slopes right from your doorstep in this ski-in/ski-out chalet in the snowy Swiss Alps.",
    image: {
      filename: "listingimage",
      url: "https://images.unsplash.com/photo-1502784444187-359ac186c5bb?ixlib=rb-4.0.3&auto=format&fit=crop&w=800&q=60",
    },
    price: 3000,
    location: "Verbier",
    country: "Switzerland",
    category: ["arctic", "mountain"],
  },
  {
    title: "Safari Wilderness Lodge & Farm",
    description:
      "Experience the thrill of the wild in a comfortable safari lodge surrounded by vast grasslands and wildlife.",
    image: {
      filename: "listingimage",
      url: "https://images.unsplash.com/photo-1493246507139-91e8fad9978e?ixlib=rb-4.0.3&auto=format&fit=crop&w=800&q=60",
    },
    price: 4000,
    location: "Serengeti National Park",
    country: "Tanzania",
    category: ["farms", "camping", "trending"],
  },
  {
    title: "Historic Canal Houseboat",
    description:
      "Stay in a piece of history in this beautifully preserved canal houseboat in Amsterdam's iconic heritage district.",
    image: {
      filename: "listingimage",
      url: "https://images.unsplash.com/photo-1504280390367-361c6d9f38f4?ixlib=rb-4.0.3&auto=format&fit=crop&w=800&q=60",
    },
    price: 1800,
    location: "Amsterdam",
    country: "Netherlands",
    category: ["boats", "iconic"],
  },
  {
    title: "Private Island Villa & Lagoon",
    description:
      "Have an entire tropical island to yourself with private overwater bungalows, turquoise lagoons, and chef services.",
    image: {
      filename: "listingimage",
      url: "https://images.unsplash.com/photo-1618140052121-39fc6db33972?ixlib=rb-4.0.3&auto=format&fit=crop&w=800&q=60",
    },
    price: 10000,
    location: "Fiji",
    country: "Fiji",
    category: ["beach", "pools", "trending"],
  },
  {
    title: "Charming Farm Cottage in the Cotswolds",
    description:
      "Escape to the picturesque Cotswolds in this quaint and charming stone cottage surrounded by organic farm fields.",
    image: {
      filename: "listingimage",
      url: "https://images.unsplash.com/photo-1602088113235-229c19758e9f?ixlib=rb-4.0.3&auto=format&fit=crop&w=800&q=60",
    },
    price: 1200,
    location: "Cotswolds",
    country: "United Kingdom",
    category: ["farms", "trending"],
  },
  {
    title: "Historic Scottish Castle Estate",
    description:
      "Live like royalty in this historic 16th-century castle in the Scottish Highlands with grand banquet halls and loch views.",
    image: {
      filename: "listingimage",
      url: "https://images.unsplash.com/photo-1585543805890-6051f7829f98?ixlib=rb-4.0.3&auto=format&fit=crop&w=800&q=60",
    },
    price: 4500,
    location: "Scottish Highlands",
    country: "United Kingdom",
    category: ["castles", "trending"],
  },
  {
    title: "Tropical Infinity Pool Villa in Phuket",
    description:
      "Escape to a tropical paradise in this luxurious villa featuring an expansive cliffside infinity pool overlooking the Andaman Sea.",
    image: {
      filename: "listingimage",
      url: "https://images.unsplash.com/photo-1470165301023-58dab8118cc9?ixlib=rb-4.0.3&auto=format&fit=crop&w=800&q=60",
    },
    price: 3000,
    location: "Phuket",
    country: "Thailand",
    category: ["pools", "beach", "trending"],
  },
  {
    title: "Arctic Glass Igloo Under the Aurora",
    description:
      "Sleep under the starry night sky and watch the magical Northern Lights from the comfort of your heated glass igloo.",
    image: {
      filename: "listingimage",
      url: "https://images.unsplash.com/photo-1518684079-3c830dcef090?ixlib=rb-4.0.3&auto=format&fit=crop&w=800&q=60",
    },
    price: 3800,
    location: "Rovaniemi",
    country: "Finland",
    category: ["arctic", "trending"],
  },
];

module.exports = { data: sampleListings };