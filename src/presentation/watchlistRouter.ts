import { Router, type Request, type Response } from "express";
import { z } from "zod";
import type { AuthService } from "../application/auth/AuthService.js";
import type { WatchlistService } from "../application/watchlists/WatchlistService.js";
import {
  InvalidWatchlistError,
  WatchlistItemNotFoundError,
  WatchlistNotFoundError
} from "../application/watchlists/WatchlistErrors.js";
import { sendApiError } from "./apiError.js";
import { requireAuthenticated } from "./authentication.js";

const idSchema = z.string().trim().min(1).max(191);
const nameSchema = z.string().trim().min(1).max(191);
const noteSchema = z.string().trim().max(512).optional();

const watchlistSchema = z.object({ name: nameSchema }).strict();
const itemSchema = z.object({
  assetId: idSchema,
  note: noteSchema
}).strict();

function respondWithWatchlistError(error: unknown, request: Request, response: Response): boolean {
  if (error instanceof InvalidWatchlistError) {
    sendApiError(request, response, 400, "INVALID_WATCHLIST", error.message);
    return true;
  }
  if (error instanceof WatchlistNotFoundError) {
    sendApiError(request, response, 404, "WATCHLIST_NOT_FOUND", "Watchlist was not found.");
    return true;
  }
  if (error instanceof WatchlistItemNotFoundError) {
    sendApiError(request, response, 404, "WATCHLIST_ITEM_NOT_FOUND", "Watchlist item was not found.");
    return true;
  }
  return false;
}

function userId(request: Request, response: Response): string | null {
  const id = request.authenticatedUser?.id;
  if (!id) {
    sendApiError(request, response, 401, "AUTHENTICATION_REQUIRED", "Authentication required.");
    return null;
  }
  return id;
}

export function createWatchlistRouter(
  authService: AuthService,
  watchlistService: WatchlistService
): Router {
  const router = Router();
  router.use(requireAuthenticated(authService));
  router.use((_request, response, next) => {
    response.setHeader("Cache-Control", "no-store");
    next();
  });

  router.get("/", async (request, response) => {
    const id = userId(request, response);
    if (!id) return;
    response.status(200).json({ items: await watchlistService.list(id) });
  });

  router.post("/", async (request, response) => {
    const id = userId(request, response);
    if (!id) return;
    const parsed = watchlistSchema.safeParse(request.body);
    if (!parsed.success) {
      sendApiError(request, response, 400, "INVALID_WATCHLIST", "Invalid watchlist request.");
      return;
    }
    try {
      response.status(201).json({ watchlist: await watchlistService.create(id, parsed.data) });
    } catch (error) {
      if (!respondWithWatchlistError(error, request, response)) throw error;
    }
  });

  router.get("/:id", async (request, response) => {
    const id = userId(request, response);
    const watchlistId = idSchema.safeParse(request.params.id);
    if (!id) return;
    if (!watchlistId.success) {
      sendApiError(request, response, 400, "INVALID_WATCHLIST_ID", "Invalid watchlist identifier.");
      return;
    }
    try {
      response.status(200).json({ watchlist: await watchlistService.get(id, watchlistId.data) });
    } catch (error) {
      if (!respondWithWatchlistError(error, request, response)) throw error;
    }
  });

  router.put("/:id", async (request, response) => {
    const id = userId(request, response);
    const watchlistId = idSchema.safeParse(request.params.id);
    const parsed = watchlistSchema.safeParse(request.body);
    if (!id) return;
    if (!watchlistId.success) {
      sendApiError(request, response, 400, "INVALID_WATCHLIST_ID", "Invalid watchlist identifier.");
      return;
    }
    if (!parsed.success) {
      sendApiError(request, response, 400, "INVALID_WATCHLIST", "Invalid watchlist request.");
      return;
    }
    try {
      response.status(200).json({ watchlist: await watchlistService.update(id, watchlistId.data, parsed.data) });
    } catch (error) {
      if (!respondWithWatchlistError(error, request, response)) throw error;
    }
  });

  router.delete("/:id", async (request, response) => {
    const id = userId(request, response);
    const watchlistId = idSchema.safeParse(request.params.id);
    if (!id) return;
    if (!watchlistId.success) {
      sendApiError(request, response, 400, "INVALID_WATCHLIST_ID", "Invalid watchlist identifier.");
      return;
    }
    try {
      await watchlistService.remove(id, watchlistId.data);
      response.status(204).end();
    } catch (error) {
      if (!respondWithWatchlistError(error, request, response)) throw error;
    }
  });

  router.post("/:id/items", async (request, response) => {
    const id = userId(request, response);
    const watchlistId = idSchema.safeParse(request.params.id);
    const parsed = itemSchema.safeParse(request.body);
    if (!id) return;
    if (!watchlistId.success) {
      sendApiError(request, response, 400, "INVALID_WATCHLIST_ID", "Invalid watchlist identifier.");
      return;
    }
    if (!parsed.success) {
      sendApiError(request, response, 400, "INVALID_WATCHLIST_ITEM", "Invalid watchlist item request.");
      return;
    }
    try {
      response.status(201).json({
        item: await watchlistService.addItem(id, watchlistId.data, parsed.data)
      });
    } catch (error) {
      if (!respondWithWatchlistError(error, request, response)) throw error;
    }
  });

  router.delete("/:id/items/:itemId", async (request, response) => {
    const id = userId(request, response);
    const watchlistId = idSchema.safeParse(request.params.id);
    const itemId = idSchema.safeParse(request.params.itemId);
    if (!id) return;
    if (!watchlistId.success || !itemId.success) {
      sendApiError(request, response, 400, "INVALID_WATCHLIST_ID", "Invalid watchlist identifier.");
      return;
    }
    try {
      await watchlistService.removeItem(id, watchlistId.data, itemId.data);
      response.status(204).end();
    } catch (error) {
      if (!respondWithWatchlistError(error, request, response)) throw error;
    }
  });

  return router;
}
