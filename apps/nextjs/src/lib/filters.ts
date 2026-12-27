import { z } from "zod";

import { allTopics } from "./questions";

export const filtersSchema = z.object({
  topics: z.array(z.enum(allTopics)).min(1).max(allTopics.length),
  format: z.enum(["both", "multipleChoice", "shortAnswer"]),
  kind: z.enum(["both", "tossup", "bonus"]),
  packet: z
    .string()
    .max(512)
    .regex(/^(?:https?:\/\/|starter\/)[^#]*$/)
    .optional(),
});
