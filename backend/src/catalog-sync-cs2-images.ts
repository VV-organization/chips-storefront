import { runCatalogMetadataCli } from "./catalog-sync-metadata";

// Retain the historical command while publishing through the guarded metadata path.
if (require.main === module) runCatalogMetadataCli(["--game=cs2"]);
