import { ArgumentError, parseArguments, PREFLIGHT_USAGE } from "./arguments";

describe("parseArguments (#1611)", () => {
  it("defaults to text output and no topology", () => {
    expect(parseArguments([])).toEqual({ json: false, help: false });
  });

  it("reads every option, in both spellings", () => {
    const args = parseArguments([
      "--app-url",
      "https://app.example.com",
      "--farm-url=https://farm.example.com:8443",
      "--replicas",
      "3",
      "--json",
    ]);

    expect(args.appUrl?.href).toBe("https://app.example.com/");
    expect(args.farmUrl?.href).toBe("https://farm.example.com:8443/");
    expect(args.replicas).toBe(3);
    expect(args.json).toBe(true);
  });

  it.each([["--help"], ["-h"]])("reads %s", (flag) => {
    expect(parseArguments([flag]).help).toBe(true);
  });

  it.each([
    [["--app"], 'unknown option "--app"; see --help'],
    [["extra"], 'unknown option "extra"; see --help'],
    [["--app-url"], "--app-url needs a value"],
    [["--app-url", "--json"], "--app-url needs a value"],
    [["--app-url="], "--app-url needs a value"],
    [["--json=yes"], "--json takes no value"],
    [["--app-url", "app.example.com"], "--app-url must be a URL such as https://app.example.com"],
    [["--app-url", "ftp://app.example.com"], "--app-url must be an http or https URL"],
    [["--farm-url", "https://u:p@farm.example.com"], "--farm-url must not carry credentials"],
    [["--app-url", "https://app.example.com/login"], "--app-url must be an origin, with no path"],
    [["--replicas", "0"], "--replicas must be a whole number between 1 and 64"],
    [["--replicas", "65"], "--replicas must be a whole number between 1 and 64"],
    [["--replicas", "two"], "--replicas must be a whole number between 1 and 64"],
    [["--replicas", "1", "--replicas", "2"], "--replicas is given twice"],
  ])("refuses %j", (argv, message) => {
    expect(() => parseArguments(argv)).toThrow(ArgumentError);
    expect(() => parseArguments(argv)).toThrow(message);
  });

  it("lists every option it accepts in the usage, two spaces in — the shape the docs check reads", () => {
    const listed = PREFLIGHT_USAGE.split("\n")
      .map((line) => /^ {2}(?:-[a-z], )?(--[a-z][a-z-]*)/.exec(line)?.[1])
      .filter(Boolean);

    expect(listed).toEqual(["--app-url", "--farm-url", "--replicas", "--json", "--help"]);
  });
});
