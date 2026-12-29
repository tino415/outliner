import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const folder = "doc/adr";
const list = "README.md";

const files = readdirSync(folder)
  .filter((file) => file !== list)
  .sort();
const records = files.filter(isNamedLikeARecord);
const listText = readFileSync(join(folder, list), "utf8");
const links = linksIn(listText);
const entries = entriesIn(listText);

const problems = [
  ...misnamedFiles(),
  ...repeatedNumbers(),
  ...skippedNumbers(),
  ...wrongHeadings(),
  ...recordsNotListedOnce(),
  ...linksToNoFile(),
  ...entriesWithAnotherNumber(),
];

for (const problem of problems) console.error(problem);
if (problems.length > 0) process.exit(1);
console.log(`${folder}: ${records.length} records, numbered and listed once each`);

function misnamedFiles() {
  return files
    .filter((file) => !isNamedLikeARecord(file))
    .map((file) => `${folder}/${file}: is not named NNNN-<slug>.md`);
}

function repeatedNumbers() {
  const numbers = new Set(records.map(numberOf));
  return [...numbers]
    .map((number) => ({ number, sharing: records.filter((file) => numberOf(file) === number) }))
    .filter(({ sharing }) => sharing.length > 1)
    .map(({ number, sharing }) => `${folder}: number ${number} is used by ${sharing.join(" and ")}`);
}

function skippedNumbers() {
  const numbers = records.map(numberOf);
  const highest = Math.max(0, ...numbers);
  return Array.from({ length: highest }, (_, index) => index + 1)
    .filter((number) => !numbers.includes(number))
    .map((number) => `${folder}: number ${number} is used by no record, and a later one is taken`);
}

function wrongHeadings() {
  return records
    .filter((file) => !headingOf(file).startsWith(`# ${numberOf(file)}. `))
    .map((file) => `${folder}/${file}: heading is "${headingOf(file)}", not "# ${numberOf(file)}. …"`);
}

function recordsNotListedOnce() {
  return records
    .map((file) => ({ file, times: entries.filter((entry) => entry.file === file).length }))
    .filter(({ times }) => times !== 1)
    .map(({ file, times }) => `${folder}/${file}: has ${times} entries in ${list}, not one`);
}

function linksToNoFile() {
  return links
    .filter((link) => !existsSync(join(folder, link)))
    .map((link) => `${folder}/${list}: links to ${link}, which is not there`);
}

function entriesWithAnotherNumber() {
  return entries
    .filter(({ file }) => isNamedLikeARecord(file))
    .filter(({ line, file }) => !line.startsWith(`${numberOf(file)}. [`))
    .map(({ line, file }) => `${folder}/${list}: "${line}" is not numbered ${numberOf(file)}, like ${file}`);
}

function isNamedLikeARecord(file) {
  return /^\d{4}-[a-z0-9]+(-[a-z0-9]+)*\.md$/.test(file);
}

function numberOf(file) {
  return Number(file.slice(0, 4));
}

function headingOf(file) {
  return readFileSync(join(folder, file), "utf8").split("\n", 1)[0];
}

function entriesIn(markdown) {
  const listItemOpeningWithALink = /^(\d+\.|[-*+]) +\[/;
  return markdown
    .split("\n")
    .filter((line) => listItemOpeningWithALink.test(line))
    .map((line) => ({ line, file: linksIn(line)[0] ?? "" }));
}

function linksIn(markdown) {
  const linkToAFile = /\]\((?!\w+:|#)([^)#]+)/g;
  return [...markdown.matchAll(linkToAFile)].map(([, file]) => file);
}
