import { z } from "zod";
import { maxGuests, menu, tableCount } from "./pos";

const selection = z.object({
  ramen: z.enum(menu.ramen.map((item) => item.id)),
  topping: z.enum(menu.toppings.map((item) => item.id)),
});
export const editSchema = z.object({
  guestCount: z.int().min(1).max(maxGuests),
  selections: z.array(selection).min(1).max(maxGuests),
}).refine((order) => order.guestCount === order.selections.length);
export const createSchema = editSchema.safeExtend({
  tableNumber: z.int().min(1).max(tableCount),
});

export const transitions = {
  pay: { from: "pending", to: "awaiting_cook" },
  depart: { from: "dining", to: "departed" },
} as const;

export const itemTransitions = {
  start: { from: "awaiting_cook", to: "cooking" },
  complete: { from: "cooking", to: "completed" },
} as const;
