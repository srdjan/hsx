// @light-fp adapter -- example app
/**
 * Active Search Example - Branded IDs
 *
 * Demonstrates type-safe element IDs for HTMX targeting.
 */
import { id } from "@srdjan/hsx";

export const ids = {
  results: id("search-results"),
  indicator: id("search-indicator"),
};
