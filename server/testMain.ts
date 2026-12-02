import { serve } from "./serve";
import { MIGRATIONS, Migration } from "../src/migrations";

/** The sync server for browser tests: OUTLINE_TEST_EXTRA_MIGRATIONS puts its schema that many above the build's. Neither the package nor the image ships it. */
serve([...MIGRATIONS, ...migrationsThatChangeNothing(Number(process.env.OUTLINE_TEST_EXTRA_MIGRATIONS ?? 0))]);

function migrationsThatChangeNothing(count: number): Migration[] {
  return Array.from({ length: count }, () => (doc) => doc);
}
