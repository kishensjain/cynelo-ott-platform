import Movie from "../models/movie.model.js";
import Genre from "../models/genre.model.js";
import asyncHandler from "../middlewares/asyncHandler.js";
import { Request } from "express";
import cloudinary from "../config/cloudinary.js";
import User from "../models/user.model.js";

const normalizePagination = (req: Request) => {
  const page = Math.max(
    Number.parseInt(String(req.query.page || ""), 10) || 1,
    1,
  );
  const limit = Math.min(
    Math.max(Number.parseInt(String(req.query.limit || ""), 10) || 20, 1),
    50,
  );
  return { page, limit, skip: (page - 1) * limit };
};

export const createMovie = asyncHandler(async (req, res) => {
  const { name, year, genre, detail } = req.body;

  if (!name || !year || !genre || !detail) {
    res.status(400);
    throw new Error("name, year, genre and detail are required");
  }

  if (!req.file) {
    res.status(400);
    throw new Error("Movie image is required");
  }

  let parsedCast: string[] = [];

  if (req.body.cast) {
    try {
      parsedCast = JSON.parse(req.body.cast);
      if (!Array.isArray(parsedCast)) {
        res.status(400);
        throw new Error("Cast must be an array");
      }
    } catch {
      res.status(400);
      throw new Error("Invalid cast format");
    }
  }

  const genreExists = await Genre.findById(genre);

  if (!genreExists) {
    res.status(400);
    throw new Error("Genre not found");
  }

  const result = await cloudinary.uploader.upload(
    // std data URI: data:[type];[encoding],[data]
    // Cloudinary can accept a Data URI, which looks like: data:image/jpeg;base64,/9j/4AAQSkZJRg...
    `data:${req.file.mimetype};base64,${req.file.buffer.toString("base64")}`,
    {
      folder: "movies",
    },
  );

  const movie = await Movie.create({
    name,
    image: result.secure_url,
    imagePublicId: result.public_id,
    year,
    genre,
    detail,
    cast: parsedCast,
  });

  res.status(201).json(movie);
});

export const getAllMovies = asyncHandler(async (req, res) => {
  const { page, limit, skip } = normalizePagination(req);

  const [movies, total] = await Promise.all([
    Movie.find()
      .populate("genre", "name")
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),

    Movie.countDocuments(),
  ]);

  res.json({
    movies,
    page,
    limit,
    total,
    pages: Math.ceil(total / limit),
  });
});

export const searchMovies = asyncHandler(async (req, res) => {
  const { page, limit, skip } = normalizePagination(req);

  const query = String(req.query.query || req.query.q || "").trim();
  const genre = String(req.query.genre || "").trim();
  const year = Number.parseInt(String(req.query.year || ""), 10);

  const filter: Record<string, any> = {};

  if (query) {
    const safeQuery = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

    filter.$or = [
      { name: { $regex: safeQuery, $options: "i" } },
      { detail: { $regex: safeQuery, $options: "i" } },
      { cast: { $regex: safeQuery, $options: "i" } },
    ];
  }

  if (genre) filter.genre = genre;

  if (Number.isInteger(year)) filter.year = year;

  const [movies, total] = await Promise.all([
    Movie.find(filter)
      .populate("genre", "name")
      .sort({ rating: -1, numReviews: -1, name: 1 })
      .skip(skip)
      .limit(limit),

    Movie.countDocuments(filter),
  ]);

  res.json({
    movies,
    query,
    page,
    limit,
    total,
    pages: Math.ceil(total / limit),
  });
});

export const getSpecificMovie = asyncHandler(async (req, res) => {
  const movie = await Movie.findById(req.params.id)
    .populate("genre", "name");

  if (!movie) {
    res.status(404);
    throw new Error("Movie not found");
  }

  res.json(movie);
});

export const chatAboutMovie = asyncHandler(async (req, res) => {
  const movie = await Movie.findById(req.params.id).populate("genre", "name");

  if (!movie) {
    res.status(404);
    throw new Error("Movie or series not found");
  }

  const message = typeof req.body.message === "string" ? req.body.message.trim() : "";
  const history = Array.isArray(req.body.history) ? req.body.history : [];

  if (!message) {
    res.status(400);
    throw new Error("A message is required");
  }
  if (message.length > 2000) {
    res.status(400);
    throw new Error("Message is too long");
  }

  const apiKey = process.env.OLLAMA_API_KEY;
  if (!apiKey) {
    res.status(503);
    throw new Error("AI chat is not configured");
  }

  const genreName =
    typeof movie.genre === "object" && movie.genre && "name" in movie.genre
      ? String(movie.genre.name)
      : "Unknown";
  const cast = Array.isArray(movie.cast) ? movie.cast.join(", ") : "";
  type ChatHistoryItem = { role: "user" | "assistant"; content: string };
  const safeHistory: ChatHistoryItem[] = history
    .slice(-8)
    .filter(
      (item: unknown): item is ChatHistoryItem =>
        Boolean(
          item &&
            typeof item === "object" &&
            ("role" in item &&
              (item.role === "user" || item.role === "assistant") &&
              "content" in item &&
              typeof item.content === "string"),
        ),
    )
    .map((item: ChatHistoryItem) => ({
      role: item.role,
      content: item.content.slice(0, 2000),
    }));

  const systemPrompt =
    `You are a helpful movie and series assistant for Cynelo. ` +
    `Only answer using the title information supplied below and facts you can reliably know. ` +
    `If a question cannot be answered from that context or reliable knowledge, kindly say "I don't know." ` +
    `Do not invent plot details, cast, release information, or trivia. ` +
    `Keep answers concise and focused on the title.\n\n` +
    `Title: ${movie.name}\nYear: ${movie.year}\nGenre: ${genreName}\n` +
    `Cast: ${cast || "Not provided"}\nSummary: ${movie.detail}`;

  const apiUrl =
    (process.env.OLLAMA_API_URL || "https://ollama.com/v1").replace(/\/$/, "") +
    "/chat/completions";

  const response = await fetch(apiUrl, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: process.env.OLLAMA_MODEL || "deepseek-v4.1-flash",
      messages: [
        { role: "system", content: systemPrompt },
        ...safeHistory,
        { role: "user", content: message },
      ],
      temperature: 0.2,
    }),
  });

  if (!response.ok) {
    const providerError = await response.text();
    console.error("Ollama chat request failed", response.status, providerError.slice(0, 300));

    if (response.status === 402) {
      res.status(503);
      throw new Error("AI chat is temporarily unavailable");
    }
    if (response.status === 401 || response.status === 403) {
      res.status(503);
      throw new Error("AI chat is temporarily unavailable");
    }

    res.status(502);
    throw new Error("The AI service is temporarily unavailable");
  }

  const result = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const reply = result.choices?.[0]?.message?.content?.trim();

  if (!reply) {
    res.status(502);
    throw new Error("The AI service returned an empty response");
  }

  res.json({ reply });
});

export const toggleMovieLike = asyncHandler(async (req, res) => {
  const movieId = req.params.id;
  const movieExists = await Movie.exists({ _id: movieId });
  if (!movieExists) {
    res.status(404);
    throw new Error("Movie not found");
  }

  const user = await User.findById(req.user!._id);
  if (!user) {
    res.status(404);
    throw new Error("User not found");
  }

  const alreadyLiked = user.likedMovies.some((id) => id.toString() === movieId);
  if (alreadyLiked) {
    await User.updateOne(
      { _id: user._id },
      {
        $pull: {
          likedMovies: movieId,
          watchlistMovies: movieId,
        },
      },
    );
  } else {
    await User.updateOne(
      { _id: user._id },
      {
        $addToSet: {
          likedMovies: movieId,
          watchlistMovies: movieId,
        },
      },
    );
  }

  res.json({ liked: !alreadyLiked });
});

export const toggleMovieWatchlist = asyncHandler(async (req, res) => {
  const movieId = req.params.id;
  const movieExists = await Movie.exists({ _id: movieId });
  if (!movieExists) {
    res.status(404);
    throw new Error("Movie not found");
  }

  const user = await User.findById(req.user!._id);
  if (!user) {
    res.status(404);
    throw new Error("User not found");
  }

  const isInWatchlist = user.watchlistMovies.some(
    (id) => id.toString() === movieId,
  );

  await User.updateOne(
    { _id: user._id },
    isInWatchlist
      ? { $pull: { watchlistMovies: movieId } }
      : { $addToSet: { watchlistMovies: movieId } },
  );

  res.json({ saved: !isInWatchlist });
});

export const updateMovie = asyncHandler(async (req, res) => {
  const movie = await Movie.findById(req.params.id);

  if (!movie) {
    res.status(404);
    throw new Error("Movie not found");
  }

  if (req.body.name !== undefined) {
    movie.name = req.body.name;
  }

  if (req.body.year !== undefined) {
    movie.year = req.body.year;
  }

  if (req.body.genre !== undefined) {
    movie.genre = req.body.genre;
  }

  if (req.body.detail !== undefined) {
    movie.detail = req.body.detail;
  }

  let parsedCast: string[] = [];
  if (req.body.cast !== undefined) {
    try {
      parsedCast = JSON.parse(req.body.cast);

      if (!Array.isArray(parsedCast)) {
        res.status(400);
        throw new Error("Cast must be an array");
      }

      movie.cast = parsedCast;
    } catch {
      res.status(400);
      throw new Error("Invalid cast format");
    }
  }

  if (req.body.genre !== undefined) {
    const genreExists = await Genre.exists({ _id: req.body.genre });

    if (!genreExists) {
      res.status(400);
      throw new Error("Genre not found");
    }
  }

  if (req.file) {
    const result = await cloudinary.uploader.upload(
      `data:${req.file.mimetype};base64,${req.file.buffer.toString("base64")}`,
      {
        folder: "movies",
      },
    );

    if (movie.imagePublicId) {
      await cloudinary.uploader.destroy(movie.imagePublicId);
    }

    movie.image = result.secure_url;
    movie.imagePublicId = result.public_id;
  }

  res.json(await movie.save());
});

export const movieReview = asyncHandler(async (req, res) => {
  const { rating, comment } = req.body;

  const numericRating = Number(rating);

  if (
    !Number.isFinite(numericRating) ||
    numericRating < 1 ||
    numericRating > 5 ||
    !comment?.trim()
  ) {
    res.status(400);
    throw new Error("Rating must be between 1 and 5 and comment is required");
  }

  const movie = await Movie.findById(req.params.id);

  if (!movie) {
    res.status(404);
    throw new Error("Movie not found");
  }

  if (
    movie.reviews.some(
      (review) => review.user.toString() === req.user!._id.toString(),
    )
  ) {
    res.status(400);
    throw new Error("Movie already reviewed");
  }

  movie.reviews.push({
    name: req.user!.username,
    rating: numericRating,
    comment: comment.trim(),
    user: req.user!._id,
  });

  movie.numReviews = movie.reviews.length;

  movie.rating =
    movie.reviews.reduce((sum, item) => sum + item.rating, 0) /
    movie.reviews.length;

  await movie.save();

  res.status(201).json({
    message: "Review added",
    movie,
  });
});

export const deleteMovie = asyncHandler(async (req, res) => {
  const movie = await Movie.findById(req.params.id);

  if (!movie) {
    res.status(404);
    throw new Error("Movie not found");
  }

  if (movie.imagePublicId) {
    await cloudinary.uploader.destroy(movie.imagePublicId);
  }

  await movie.deleteOne();
  await User.updateMany(
    {},
    {
      $pull: {
        likedMovies: movie._id,
        watchlistMovies: movie._id,
      },
    },
  );

  res.json({
    message: "Movie deleted successfully",
  });
});

export const deleteReview = asyncHandler(async (req, res) => {
  const { movieId, reviewId } = req.body;

  const movie = await Movie.findById(movieId);

  if (!movie) {
    res.status(404);
    throw new Error("Movie not found");
  }

  const reviewIndex = movie.reviews.findIndex(
    (review) => review._id!.toString() === reviewId,
  );

  if (reviewIndex === -1) {
    res.status(404);
    throw new Error("Review not found");
  }

  const review = movie.reviews[reviewIndex];
  const reviewUser = review.user as unknown;
  const reviewOwnerId =
    reviewUser &&
    typeof reviewUser === "object" &&
    "_id" in reviewUser &&
    reviewUser._id
      ? String(reviewUser._id)
      : String(reviewUser);

  if (
    !req.user?.isAdmin &&
    reviewOwnerId !== req.user!._id.toString()
  ) {
    res.status(403);
    throw new Error("You can only delete your own review");
  }

  movie.reviews.splice(reviewIndex, 1);

  movie.numReviews = movie.reviews.length;

  movie.rating = movie.numReviews
    ? movie.reviews.reduce((sum, item) => sum + item.rating, 0) /
      movie.numReviews
    : 0;

  await movie.save();

  res.json({
    message: "Review deleted successfully",
  });
});

export const getNewMovies = asyncHandler(async (req, res) => {
  const movies = await Movie.find()
    .populate("genre", "name")
    .sort({ createdAt: -1 })
    .limit(10);

  res.json(movies);
});

export const getTopMovies = asyncHandler(async (req, res) => {
  const movies = await Movie.find()
    .populate("genre", "name")
    .sort({
      rating: -1,
      numReviews: -1,
      createdAt: -1,
    })
    .limit(10);

  res.json(movies);
});

export const getRandomMovies = asyncHandler(async (req, res) => {
  const movies = await Movie.aggregate([
    {
      $sample: {
        size: 10,
      },
    },
  ]);

  res.json(movies);
});
