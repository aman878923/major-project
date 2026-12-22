const { cloudinary } = require("../cloudConfig");
const ExpressError = require("./ExpressError");

const MAX_PHOTOS = 8;

function getPhotos(listing) {
  return listing?.photos?.length ? listing.photos : listing?.image?.url ? [listing.image] : [];
}

function arrangePhotos(listing, files, { photoOrder, removePhoto = [], coverPhoto, image }) {
  const current = getPhotos(listing);
  const kept = current.map((photo, index) => ({ photo, index, rank: photoOrder?.[index] ?? index + 1 }))
    .filter(({ index }) => !removePhoto.includes(index))
    .sort((a, b) => (b.index === coverPhoto) - (a.index === coverPhoto) || a.rank - b.rank)
    .map(({ photo }) => photo);
  const uploads = files.map(({ path, filename }) => ({
    url: path.replace("/upload/", "/upload/q_auto,f_auto,w_1200/"), filename,
  }));
  const photos = [...kept, ...uploads];
  if (!photos.length && image?.url) photos.push({ url: image.url });
  if (photos.length > MAX_PHOTOS) throw new ExpressError(400, "A listing can have up to 8 photos.");
  return photos;
}

async function destroyPhotos(photos) {
  const filenames = new Set(photos.map(({ filename }) => filename).filter(Boolean));
  await Promise.all([...filenames].map(async (filename) => {
    try {
      await cloudinary.uploader.destroy(filename);
    } catch (error) {
      console.error("Cloudinary photo deletion failed:", error.message);
    }
  }));
}

function thumbnailUrl(url, width = 600) {
  if (typeof url !== "string" || !url) return url;
  if (url.includes("res.cloudinary.com") && url.includes("/upload/")) {
    return url.replace(/\/upload\/(?:[^/]+\/)?/, `/upload/q_auto,f_auto,w_${width},c_limit/`);
  }
  if (url.includes("images.unsplash.com")) {
    const separator = url.includes("?") ? "&" : "?";
    return url.includes("w=")
      ? url.replace(/([?&])w=\d+/, `$1w=${width}`)
      : `${url}${separator}w=${width}&auto=format&fit=crop`;
  }
  return url;
}

module.exports = { MAX_PHOTOS, getPhotos, arrangePhotos, destroyPhotos, thumbnailUrl };
