# 🌍 Wanderlust

A full-stack vacation rental and homestay platform inspired by Airbnb. **Wanderlust** allows users to discover, list, manage, and review unique accommodations worldwide.

---

## ✨ Features

- 🔐 **Authentication & Authorization**
  - Secure user signup, login, and logout powered by Passport.js.
  - Role-based permissions: only listing owners can edit/delete their listings; only review authors can delete their reviews.
  - Session management with persistent MongoDB store (`connect-mongo`).

- 🏡 **Listing Management (CRUD)**
  - Browse all available properties with responsive photo cards and price details.
  - Create new listings with multi-format image uploads.
  - Edit property details, update pricing, location, and replace images.
  - Delete listings with automatic cascading cleanup of associated reviews.

- ☁️ **Cloud Media Storage**
  - Integrated with **Cloudinary** for scalable image hosting, delivery optimization, and on-the-fly transformations.

- ⭐ **Review & Rating System**
  - Leave ratings (1 to 5 stars) and detailed comments on listings.
  - Interactive review deletion with automatic reference cleanup in the database.

- 🔍 **Search Functionality**
  - Case-insensitive search across listing titles, descriptions, and locations.

- 🛡️ **Data Validation & Error Handling**
  - Server-side data validation using **Joi** schemas before database writes.
  - Custom error handling (`ExpressError`, `WrapAsync`) and user-friendly flash notifications.

---

## 🛠️ Tech Stack

| Layer | Technology |
|---|---|
| **Runtime & Server** | [Node.js](https://nodejs.org/), [Express.js](https://expressjs.com/) |
| **Database & ODM** | [MongoDB](https://www.mongodb.com/), [Mongoose](https://mongoosejs.com/) |
| **Authentication** | [Passport.js](http://www.passportjs.org/), `passport-local`, `passport-local-mongoose` |
| **Session Store** | `express-session`, `connect-mongo` |
| **Template Engine** | [EJS](https://ejs.co/), `ejs-mate` |
| **File Upload & Cloud** | [Multer](https://github.com/expressjs/multer), [Cloudinary](https://cloudinary.com/) (`multer-storage-cloudinary`) |
| **Validation** | [Joi](https://joi.dev/) |
| **Styling & UI** | HTML5, CSS3, Bootstrap, FontAwesome |

---

## 📁 Project Structure

```text
major-project/
├── app.js                   # Application entry point & middleware configuration
├── cloudConfig.js           # Cloudinary SDK & Multer storage setup
├── middleware.js            # Auth & authorization middlewares
├── schema.js                # Joi validation schemas
├── package.json             # Dependencies and scripts
│
├── models/                  # Mongoose data models
│   ├── listing.js           # Listing schema & relationships
│   ├── review.js            # Review schema & post-delete hooks
│   └── user.js              # User schema with Passport plugin
│
├── controllers/             # Request handlers (MVC Controller layer)
│   ├── listing.js           # Listings CRUD & search logic
│   ├── reviewController.js  # Review creation & deletion logic
│   └── users.js             # User authentication flow
│
├── routes/                  # Express RESTful route definitions
│   ├── listings.js          # /listings routes
│   ├── review.js            # /listings/:id/reviews routes
│   └── user.js              # /signup, /login, /logout routes
│
├── views/                   # EJS templates
│   ├── layouts/             # Master boilerplate layout
│   ├── includes/            # Navbar, footer, and flash partials
│   ├── listings/            # Index, show, new, and edit pages
│   └── users/               # Login and signup forms
│
├── init/                    # Database seeding scripts
│   ├── data.js              # Sample listings dataset
│   └── index.js             # Seeding execution script
│
├── utils/                   # Async utilities & custom error classes
│   ├── ExpressError.js
│   └── WrapAsync.js
│
└── public/                  # Static assets (CSS, client-side JS)
```

---

## 🚀 Getting Started

### Prerequisites

- [Node.js](https://nodejs.org/) (v18 or higher recommended)
- [MongoDB](https://www.mongodb.com/) (Local instance or MongoDB Atlas cluster)
- [Cloudinary](https://cloudinary.com/) account for image uploads

---

### Installation & Setup

1. **Clone the repository:**
   ```bash
   git clone https://github.com/aman878923/major-project.git
   cd major-project
   ```

2. **Install dependencies:**
   ```bash
   npm install
   ```

3. **Configure Environment Variables:**
   Create a `.env` file in the root directory and add the following keys:
   ```env
   ATLASPASSWORD=your_mongodb_connection_uri
   SECRET=your_session_secret_key
   CLOUD_NAME=your_cloudinary_cloud_name
   CLOUD_API_KEY=your_cloudinary_api_key
   CLOUD_API_SECRET=your_cloudinary_api_secret
   ```

4. **(Optional) Seed the Database:**
   Populate the database with sample listing data:
   ```bash
   node init/index.js
   ```

5. **Start the Application:**
   ```bash
   node app.js
   ```

6. **Open in Browser:**
   Visit [`http://localhost:8000`](http://localhost:8000) in your web browser.

---

## 🛣️ API & Route Map

### Listings (`/listings`)
| Method | Route | Description | Auth Required |
|---|---|---|:---:|
| `GET` | `/listings` | Display all listings | No |
| `GET` | `/listings/search` | Search listings by query | No |
| `GET` | `/listings/new` | Render form to create new listing | Yes |
| `POST` | `/listings` | Create a new listing with image | Yes |
| `GET` | `/listings/:id` | Show details of a specific listing | No |
| `GET` | `/listings/:id/edit` | Render edit form for a listing | Yes (Owner) |
| `PUT` | `/listings/:id` | Update an existing listing | Yes (Owner) |
| `DELETE` | `/listings/:id` | Delete a listing and its reviews | Yes (Owner) |

### Reviews (`/listings/:id/reviews`)
| Method | Route | Description | Auth Required |
|---|---|---|:---:|
| `POST` | `/listings/:id/reviews` | Add a review to a listing | Yes |
| `POST` | `/listings/:id/reviews/:reviewId` | Delete a specific review | Yes (Author) |

### User Auth (`/`)
| Method | Route | Description |
|---|---|---|
| `GET` | `/signup` | Render signup form |
| `POST` | `/signup` | Register new user & auto-login |
| `GET` | `/login` | Render login form |
| `POST` | `/login` | Authenticate user session |
| `GET` | `/logout` | Terminate user session |

---

## 📄 License

This project is licensed under the [ISC License](LICENSE).
