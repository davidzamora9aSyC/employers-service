-- Normalizar cédulas existentes a solo dígitos
UPDATE "employers"."EmployerEmployeeAffiliateMember"
SET "documentId" = regexp_replace("documentId", '[^0-9]', '', 'g')
WHERE "documentId" IS NOT NULL;

UPDATE "employers"."EmployerEmployeeAffiliateMember"
SET "documentId" = NULL
WHERE "documentId" IS NOT NULL AND btrim("documentId") = '';

-- Si hubiera duplicados por empresa, conservar el afiliado más reciente y limpiar el resto
WITH ranked AS (
  SELECT
    id,
    ROW_NUMBER() OVER (
      PARTITION BY "employerId", "documentId"
      ORDER BY "joinedAt" DESC, "createdAt" DESC
    ) AS rn
  FROM "employers"."EmployerEmployeeAffiliateMember"
  WHERE "documentId" IS NOT NULL
)
UPDATE "employers"."EmployerEmployeeAffiliateMember" AS m
SET "documentId" = NULL
FROM ranked AS r
WHERE m.id = r.id AND r.rn > 1;

CREATE UNIQUE INDEX "EmployerEmployeeAffiliateMember_employerId_documentId_key"
ON "employers"."EmployerEmployeeAffiliateMember" ("employerId", "documentId");
