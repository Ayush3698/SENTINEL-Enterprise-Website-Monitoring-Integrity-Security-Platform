-- Replace full unique index on ("organizationId", "domain") with a partial unique index
-- scoped to active rows ("isDeleted" = false) so soft-deleted websites can be re-registered
-- while still blocking duplicate active domains within an organization.
DROP INDEX IF EXISTS "Website_organizationId_domain_key";

CREATE UNIQUE INDEX IF NOT EXISTS "Website_organizationId_domain_active_key"
  ON "Website" ("organizationId", "domain")
  WHERE "isDeleted" = false;

CREATE INDEX IF NOT EXISTS "Website_organizationId_domain_isDeleted_idx"
  ON "Website" ("organizationId", "domain", "isDeleted");
