// The list that `gh pr checks --json name,bucket,startedAt,completedAt,link` prints.

import { z } from 'zod';

const MAX_TEXT = 200;
const MAX_LINK = 2000;
const MAX_CHECKS = 512;

export const checksSchema = z
  .array(
    z.object({
      name: z.string().max(MAX_TEXT),
      bucket: z.string().max(MAX_TEXT),
      startedAt: z.string().max(MAX_TEXT),
      completedAt: z.string().max(MAX_TEXT),
      link: z.string().max(MAX_LINK),
    }),
  )
  .max(MAX_CHECKS);
