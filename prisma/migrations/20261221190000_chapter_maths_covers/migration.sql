-- Chapter thumbnails: replace each chapter's poster with its MathFlex maths cover (public/chapter-covers).
-- Data only, no schema change. Chapters whose slug is not listed keep their current poster.
-- Before replacing, the previous poster URL is written to the activity log (meta.previousCoverImage),
-- so any chapter can be put back from Admin -> Chapters, or by setting coverImage to that URL.
-- To change a cover later, add the new image under a NEW file name: the image optimiser caches by URL.

CREATE TEMP TABLE "_chapter_covers" ("slug" TEXT PRIMARY KEY, "img" TEXT NOT NULL);
INSERT INTO "_chapter_covers" ("slug", "img") VALUES
  ('3d-geometry', '/chapter-covers/3d-geometry.webp'),
  ('application-of-derivatives', '/chapter-covers/application-of-derivatives.webp'),
  ('basic-maths', '/chapter-covers/basic-maths.webp'),
  ('binomial-theorem', '/chapter-covers/binomial-theorem.webp'),
  ('circle', '/chapter-covers/circle.webp'),
  ('complex-numbers', '/chapter-covers/complex-numbers.webp'),
  ('continuity-and-differentiability', '/chapter-covers/continuity-and-differentiability.webp'),
  ('definite-integrals', '/chapter-covers/definite-integrals.webp'),
  ('determinants', '/chapter-covers/determinants.webp'),
  ('differential-equations', '/chapter-covers/differential-equations.webp'),
  ('ellipse', '/chapter-covers/ellipse.webp'),
  ('functions', '/chapter-covers/functions.webp'),
  ('hyperbola', '/chapter-covers/hyperbola.webp'),
  ('indefinite-integrals', '/chapter-covers/indefinite-integrals.webp'),
  ('inverse-trigonometric-functions', '/chapter-covers/inverse-trigonometric-functions.webp'),
  ('limits-and-derivatives', '/chapter-covers/limits-and-derivatives.webp'),
  ('mathematical-reasoning', '/chapter-covers/mathematical-reasoning.webp'),
  ('matrices', '/chapter-covers/matrices.webp'),
  ('maxima-and-minima', '/chapter-covers/maxima-and-minima.webp'),
  ('monotonicity', '/chapter-covers/monotonicity.webp'),
  ('pair-of-straight-lines', '/chapter-covers/pair-of-straight-lines.webp'),
  ('parabola', '/chapter-covers/parabola.webp'),
  ('permutations-and-combinations', '/chapter-covers/permutations-and-combinations.webp'),
  ('probability', '/chapter-covers/probability.webp'),
  ('quadratic-equations-and-expressions', '/chapter-covers/quadratic-equations-and-expressions.webp'),
  ('relations-and-functions', '/chapter-covers/relations-and-functions.webp'),
  ('relations-and-functions-advanced', '/chapter-covers/relations-and-functions.webp'),
  ('sequence-and-series', '/chapter-covers/sequence-and-series.webp'),
  ('sets-and-relations', '/chapter-covers/sets-and-relations.webp'),
  ('solution-of-triangles', '/chapter-covers/solution-of-triangles.webp'),
  ('statistics', '/chapter-covers/statistics.webp'),
  ('straight-lines', '/chapter-covers/straight-lines.webp'),
  ('trigonometric-equations', '/chapter-covers/trigonometric-equations.webp'),
  ('trigonometric-ratios-and-identities', '/chapter-covers/trigonometric-ratios-and-identities.webp'),
  ('vector-algebra', '/chapter-covers/vector-algebra.webp');

INSERT INTO "AuditLog" ("id", "actorId", "actorName", "actorEmail", "action", "entity", "entityId", "summary", "meta", "createdAt")
SELECT 'covers_' || md5(c."id" || clock_timestamp()::text), NULL, 'System (migration)', 'system', 'chapter.update', 'chapter', c."id",
       'Replaced the thumbnail of “' || c."title" || '” with the MathFlex maths cover',
       jsonb_build_object('chapterId', c."id", 'previousCoverImage', c."coverImage", 'newCoverImage', n."img"),
       CURRENT_TIMESTAMP
FROM "Chapter" c JOIN "_chapter_covers" n ON n."slug" = c."slug"
WHERE c."coverImage" IS DISTINCT FROM n."img";

UPDATE "Chapter" c SET "coverImage" = n."img", "updatedAt" = CURRENT_TIMESTAMP
FROM "_chapter_covers" n
WHERE n."slug" = c."slug" AND c."coverImage" IS DISTINCT FROM n."img";

DROP TABLE "_chapter_covers";
