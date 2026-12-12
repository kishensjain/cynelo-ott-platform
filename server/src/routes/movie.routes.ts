import express from "express";
import upload from "../middlewares/upload.middleware.js";

import {
  createMovie,
  getAllMovies,
  searchMovies,
  getSpecificMovie,
  updateMovie,
  movieReview,
  deleteMovie,
  deleteReview,
  getNewMovies,
  getTopMovies,
  getRandomMovies,
  toggleMovieLike,
  toggleMovieWatchlist,
  chatAboutMovie,
} from "../controllers/movie.controller.js";

import {
  authenticate,
  authorizeAdmin,
  checkSubscription,
} from "../middlewares/auth.middleware.js";

import checkId from "../middlewares/checkId.middleware.js";

const router = express.Router();

router.get("/search", searchMovies);
router.get("/all-movies", getAllMovies);
router.get(
  "/specific-movie/:id",
  authenticate,
  checkSubscription,
  checkId,
  getSpecificMovie,
);
router.get("/new-movies", getNewMovies);
router.get("/top-movies", getTopMovies);
router.get("/random-movies", getRandomMovies);
router.post("/:id/like", authenticate, checkId, toggleMovieLike);
router.post("/:id/watchlist", authenticate, checkId, toggleMovieWatchlist);
router.post(
  "/:id/chat",
  authenticate,
  checkSubscription,
  checkId,
  chatAboutMovie,
);

router.post(
  "/:id/reviews",
  authenticate,
  checkSubscription,
  checkId,
  movieReview,
);

router.post(
  "/",
  authenticate,
  authorizeAdmin,
  upload.single("image"),
  createMovie,
);

router.put(
  "/:id",
  authenticate,
  authorizeAdmin,
  checkId,
  upload.single("image"),
  updateMovie,
);

router.delete(
  "/delete-review",
  authenticate,
  deleteReview,
);

router.delete("/:id", authenticate, authorizeAdmin, checkId, deleteMovie);

export default router;
