-- Normalizar cédulas (solo dígitos)
UPDATE "employers"."EmployerEmployeeAffiliateInvite"
SET "documentId" = regexp_replace("documentId", '[^0-9]', '', 'g')
WHERE "documentId" IS NOT NULL;

UPDATE "employers"."EmployerEmployeeAffiliateMember"
SET "documentId" = regexp_replace("documentId", '[^0-9]', '', 'g')
WHERE "documentId" IS NOT NULL;

-- Completar miembros sin cédula desde invitación aceptada (mismo correo en la empresa)
UPDATE "employers"."EmployerEmployeeAffiliateMember" AS m
SET "documentId" = i."documentId"
FROM "employers"."EmployerEmployeeAffiliateInvite" AS i
WHERE
  m."employerId" = i."employerId"
  AND m."email" IS NOT NULL
  AND i."email" IS NOT NULL
  AND lower(m."email") = lower(i."email")
  AND i."documentId" IS NOT NULL
  AND btrim(i."documentId") <> ''
  AND (m."documentId" IS NULL OR btrim(m."documentId") = '');

-- Invitaciones pendientes sin cédula válida
DELETE FROM "employers"."EmployerEmployeeAffiliateInvite"
WHERE "documentId" IS NULL OR btrim("documentId") = '' OR length(btrim("documentId")) < 5;

-- Miembros restantes sin cédula: placeholder único por fila (solo datos legacy)
UPDATE "employers"."EmployerEmployeeAffiliateMember"
SET "documentId" = substr(replace("id"::text, '-', ''), 1, 20)
WHERE "documentId" IS NULL OR btrim("documentId") = '' OR length(btrim("documentId")) < 5;

-- Invitaciones históricas sin cédula (no pendientes ya borradas)
UPDATE "employers"."EmployerEmployeeAffiliateInvite"
SET "documentId" = substr(replace("id"::text, '-', ''), 1, 20)
WHERE "documentId" IS NULL OR btrim("documentId") = '' OR length(btrim("documentId")) < 5;

ALTER TABLE "employers"."EmployerEmployeeAffiliateInvite"
  ALTER COLUMN "documentId" SET NOT NULL;

ALTER TABLE "employers"."EmployerEmployeeAffiliateMember"
  ALTER COLUMN "documentId" SET NOT NULL;
