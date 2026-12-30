import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fetchGroup } from "@/lib/providers/gleif";
import { fetchJson, NotFoundError } from "@/lib/providers/http";
import { checkSanctions, fetchArticles, liveSources, newsName } from "@/lib/providers/live";
import { acraOpenData, companiesHouse, diditLite, fileSure, handelsregister, openSosData, registryFor, searchRegistry, toIsoDate, toStatus } from "@/lib/providers/registries";

// Payloads copy the shapes in each provider's public documentation.
type Reply = { status?: number; body?: unknown; headers?: Record<string, string> } | Error;
const calls: { url: string; init: RequestInit }[] = [];
function stub(...routes: [match: string, ...replies: Reply[]][]) {
  vi.stubGlobal("fetch", async (input: string | URL, init: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    const route = routes.find(([match]) => url.includes(match));
    if (!route) throw new Error(`no stub for ${url}`);
    const reply = (route.length > 2 ? route.splice(1, 1)[0] : route[1]) as Reply;
    if (reply instanceof Error) throw reply;
    return new Response(JSON.stringify(reply.body ?? {}), { status: reply.status ?? 200, headers: reply.headers });
  });
}
beforeEach(() => {
  calls.length = 0;
  for (const key of ["COMPANIES_HOUSE", "FILESURE", "HANDELSREGISTER", "OPENSOSDATA", "DIDIT", "OPENSANCTIONS", "DILISENSE"]) vi.stubEnv(`${key}_API_KEY`, "test-key");
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("retries", () => {
  const get = () => fetchJson("https://x.example/", {}, { source: "X", waitMs: 1 });
  it("retries a rate limit, a 5xx and a network error", async () => {
    stub(["x.example", { status: 429 }, { status: 503 }, { body: { ok: 1 } }]);
    expect(await get()).toEqual({ ok: 1 });
    stub(["x.example", new TypeError("network"), { body: { ok: 2 } }]);
    expect(await get()).toEqual({ ok: 2 });
  });
  it("stops after 3 attempts, and does not repeat a refused request", async () => {
    stub(["x.example", { status: 500 }]);
    await expect(get()).rejects.toThrow("X answered with status 500");
    expect(calls).toHaveLength(3);
    stub(["x.example", { status: 401 }]);
    await expect(get()).rejects.toThrow("refused the API key");
    expect(calls).toHaveLength(4);
    stub(["x.example", { status: 404 }]);
    await expect(get()).rejects.toThrow(NotFoundError);
  });
  it("gives up on a slow source", async () => {
    vi.stubGlobal("fetch", (_: string, init: RequestInit) => new Promise((_, reject) => init.signal!.addEventListener("abort", () => reject(init.signal!.reason))));
    await expect(fetchJson("https://x.example", {}, { source: "X", timeoutMs: 20, waitMs: 1 })).rejects.toThrow("did not answer");
  });
});

describe("status and dates", () => {
  it.each([
    ["Active", "active"], ["Live Company", "active"], ["GOOD STANDING", "active"], ["INACTIVE", "dissolved"], ["Struck Off", "dissolved"],
    ["Under Process of Striking Off", "dissolved"], ["Not Active", "dissolved"], ["Not in good standing", "unknown"], ["administration", "insolvent"],
    ["voluntary-arrangement", "insolvent"], ["In Liquidation - Creditors' Voluntary Winding Up", "insolvent"], ["INSOLVENT", "insolvent"], ["", "unknown"],
  ])("%s is %s", (text, status) => expect(toStatus(text)).toBe(status));
  it("reads MCA and ISO dates", () => {
    expect(toIsoDate("08/12/2015")).toBe("2015-08-12");
    expect(toIsoDate("2003-04-15T00:00:00")).toBe("2003-04-15");
    expect(toIsoDate("soon")).toBeNull();
  });
});

describe("registries", () => {
  const profile = { company_name: "TESCO PLC", company_number: "00445790", company_status: "active", date_of_creation: "1947-11-27", registered_office_address: { address_line_1: "Tesco House", postal_code: "AL7 1GA" }, previous_company_names: [{ name: "OLD PLC" }] };
  it("Companies House: current directors and owners with share bands", async () => {
    stub(
      ["/officers", { body: { total_results: 3, items: [
        { name: "BETHELL, Melissa", officer_role: "director", appointed_on: "2018-09-24" },
        { name: "GONE, Al", officer_role: "director", resigned_on: "2020-01-01" }, { name: "TAYLOR, Chris", officer_role: "secretary" }] } }],
      ["/persons-with", { body: { total_results: 2, items: [
        { name: "Big Owner Ltd", natures_of_control: ["voting-rights-75-to-100-percent", "ownership-of-shares-50-to-75-percent"] }, { name: "Old", ceased_on: "2019-01-01" }] } }],
      ["/company/00445790", { body: profile }],
    );
    const r = await companiesHouse.fetch("00445790");
    expect(r.company).toMatchObject({ name: "TESCO PLC", status: "active", statusText: "Active", address: "Tesco House, AL7 1GA", incorporatedOn: "1947-11-27", previousNames: ["OLD PLC"] });
    expect(r.directors).toEqual({ status: "done", items: [{ name: "Melissa BETHELL", role: "Director", appointedOn: "2018-09-24" }] });
    expect(r.owners).toMatchObject({ status: "done", items: [{ name: "Big Owner Ltd", percentMin: 50 }] });
  });
  it("Companies House: a failing officer list does not look like an empty one", async () => {
    stub(["/officers", { status: 403 }], ["/persons-with", { status: 404 }], ["/company/00445790", { body: profile }]);
    const r = await companiesHouse.fetch("00445790");
    expect(r.directors.status).toBe("failed");
    expect(r.owners).toEqual({ status: "done", items: [], note: "The registry lists no owner and gives no reason." });
  });
  it("Companies House: names lose their titles, companies keep their commas", async () => {
    stub(["/officers", { body: { total_results: 4, items: [{ name: "SEVIER, George Edmund, Mr.", officer_role: "director" }, { name: "HEARN, Julian Richard", officer_role: "director" },
      { name: "SMITH, JONES & CO LIMITED", officer_role: "corporate-director" }, { name: "A B", officer_role: "llp-designated-member" }] } }],
      ["/persons-with", { body: { total_results: 1, items: [{ name: "Mr Julian Richard Hearn", name_elements: { title: "Mr", forename: "Julian", middle_name: "Richard", surname: "Hearn" }, natures_of_control: ["right-to-share-surplus-assets-75-to-100-percent-limited-liability-partnership"] }] } }],
      ["/company/1", { body: profile }]);
    const r = await companiesHouse.fetch("1");
    expect(r.directors).toMatchObject({ items: [{ name: "George Edmund SEVIER" }, { name: "Julian Richard HEARN" }, { name: "SMITH, JONES & CO LIMITED" }, { role: "LLP designated member" }] });
    expect(r.owners).toMatchObject({ note: null, items: [{ name: "Julian Richard Hearn", percentMin: 75 }] });
  });
  it.each([
    ["exempt", { exemptions: { psc_exempt_as_trading_on_uk_regulated_market: { items: [{ exempt_from: "2018-06-18" }] } } }, {}, "trade on a public market"],
    ["an old exemption does not count", { exemptions: { x: { items: [{ exempt_to: "2023-02-02" }] } } }, {}, "gives no reason"],
    ["states nobody", {}, { items: [{ statement: "no-individual-or-entity-with-signficant-control" }] }, "nobody has significant control"],
    ["states a problem", {}, { items: [{ statement: "psc-exists-but-not-identified" }] }, "has not named its owners"],
  ])("Companies House: says why there is no owner: %s", async (_, exemptions, statements, text) => {
    stub(["/officers", { body: {} }], ["/exemptions", { body: exemptions }], ["control-statements", { body: statements }], ["/persons-with", { body: { items: [] } }], ["/company/1", { body: profile }]);
    expect((await companiesHouse.fetch("1")).owners).toMatchObject({ status: "done", items: [], note: expect.stringContaining(text) });
  });
  it("Companies House: a protected owner is not reported as no owner", async () => {
    stub(["/officers", { body: {} }], ["/persons-with", { body: { items: [{ kind: "super-secure-person-with-significant-control" }] } }], ["/company/1", { body: profile }]);
    expect((await companiesHouse.fetch("1")).owners).toMatchObject({ items: [], note: expect.stringContaining("protects the name") });
  });
  it("Companies House: stops at the last current officer, but reads every page of a closed company", async () => {
    const page = (active_count: number) => ({ body: { total_results: 200, active_count, items: Array.from({ length: 100 }, (_, i) => ({ name: `P${i}`, officer_role: "director" })) } });
    const officerCalls = () => calls.filter((c) => c.url.includes("/officers")).length;
    const rest: [string, Reply][] = [["/persons-with", { status: 404 }], ["/exemptions", { status: 404 }], ["/company/1", { body: profile }]];
    stub(["/officers", page(100)], ...rest);
    await companiesHouse.fetch("1");
    expect(officerCalls()).toBe(1);
    stub(["/officers", page(0)], ...rest);
    await companiesHouse.fetch("1");
    expect(officerCalls()).toBe(3);
  });
  it("FileSure", async () => {
    stub(["/companies/U7", { body: { meta: { priceChargedPaisa: 500 }, data: { cin: "U7", company: "CARS24", nameHistory: [], masterData: {
      companyData: { llpStatus: "Active", dateOfIncorporation: "08/12/2015", MCAMDSCompanyAddress: [{ addressType: "Registered Address", streetAddress: "10th Floor", city: "Gurugram", state: "Haryana", postalCode: "122001" }] },
      directorData: [{ FirstName: "GAJENDRA", MiddleName: "", LastName: "JANGID", dateOfAppointment: "12/09/2022", MCAUserRole: [{ cin: "U7", designation: "Director", cessationDate: "" }] },
        { FirstName: "LEFT", LastName: "ALREADY", MCAUserRole: [{ cin: "U7", designation: "Director", cessationDate: "01/01/2020" }] }] } } } }]);
    const r = await fileSure.fetch("U7");
    expect(r.company).toMatchObject({ incorporatedOn: "2015-08-12", address: "10th Floor, Gurugram, Haryana, 122001" });
    expect(r.directors).toEqual({ status: "done", items: [{ name: "GAJENDRA JANGID", role: "Director", appointedOn: "2022-12-09" }] });
    expect(r.owners.status).toBe("not_available");
    expect(r.costUsd).toBeCloseTo(0.0556, 3);
  });
  it("ACRA", async () => {
    stub(["data.gov.sg", { body: { success: true, result: { records: [{ uen: "2013", entity_name: "GRABTAXI", entity_status_description: "Live Company", registration_incorporation_date: "2013-06-14", block: "3", street_name: "MEDIA CLOSE", level_no: "01", unit_no: "03/06", postal_code: "138498", former_entity_name1: "MYTEKSI", former_entity_name2: "na" }] } } }]);
    const r = await acraOpenData.fetch("G:2013");
    expect(r.company).toMatchObject({ status: "active", address: "3 MEDIA CLOSE, #01-03/06, Singapore 138498", previousNames: ["MYTEKSI"] });
    expect(r.directors.status).toBe("not_available");
  });
  it("handelsregister.ai: shares, and no list for an AG", async () => {
    const org = { entity_id: "e", name: "Hetzner Online GmbH", status: "ACTIVE", registration: { court: "Ansbach", register_type: "HRB", register_number: "6089" }, address: { street: "Industriestraße", house_number: "25", postal_code: "91710", city: "Gunzenhausen" },
      related_persons: { current: [{ name: "Martin H", role: { label: "MANAGING_DIRECTOR", en: { long: "Managing director" } }, start_date: "2019-01-04" }, { name: "P P", role: { label: "PROCURA" } }] } };
    stub(["fetch-organization", { body: { ...org, shareholders: { entries: [{ shareholder: { entity_name: "ENSoXX GmbH" }, contribution_ratio: 0.945 }] } } }, { body: { ...org, shareholders: null } }]);
    const r = await handelsregister.fetch("e");
    expect(r.company.registrationNumber).toBe("Ansbach HRB 6089");
    expect(r.directors).toMatchObject({ items: [{ name: "Martin H", role: "Managing director" }] });
    expect(r.owners).toMatchObject({ items: [{ name: "ENSoXX GmbH", percentMin: 94.5, percentText: "94.5%" }] });
    expect((await handelsregister.fetch("e")).owners.status).toBe("not_available");
  });
  it("OpenSOSData: needs a state, and refuses a different company with the same name", async () => {
    await expect(openSosData.search({ name: "Apple", country: "US" })).rejects.toThrow("US state");
    stub(["opensosdata", { body: { success: true, cost: 0.1, data: { entityName: "APPLE INC", entityId: "111", status: "Active", officers: [] } } }]);
    expect((await openSosData.fetch(JSON.stringify(["DE", "APPLE INC", "111"]))).directors.status).toBe("not_available");
    await expect(openSosData.fetch(JSON.stringify(["DE", "APPLE INC", "222"]))).rejects.toThrow("different company");
  });
  it("OpenSOSData: reads the real answer shapes of Delaware and Florida", async () => {
    const chobani = { entityName: "CHOBANI, LLC", entityId: "5493288", status: "", formationDate: "3/6/2014", principalAddress: "", principalCity: "", officers: [],
      relatedResults: [{ entityName: "CHOBANI INC.", entityId: "6001997", status: "", state: "DE" }, { entityName: "CHOBANI, LLC", entityId: "5493288", status: "", state: "DE" }] };
    stub(["opensosdata", { body: { success: true, cost: 0.1, data: chobani } }]);
    const { candidates } = await openSosData.search({ name: "Chobani", country: "US", region: "DE" });
    expect(candidates.map((c) => [c.name, c.statusText])).toEqual([["CHOBANI, LLC", "Status not given by the state"], ["CHOBANI INC.", "Status not given by the state"]]);
    expect((await openSosData.fetch(candidates[0].ref)).company).toMatchObject({ incorporatedOn: "2014-03-06", status: "unknown", address: null });
    stub(["opensosdata", { body: { success: true, cost: 0, data: { entityName: "PUBLIX", entityId: "1", status: "Active", formationDate: "1921-12-27T00:00:00.000Z", principalAddress: "3300 PUBLIX PKWY, LAKELAND, FL, 33811", principalCity: "LAKELAND", principalState: "FL",
      officers: [{ name: "METZ, MERRIANN M.", title: "SVP" }, { name: "HOLDCO, LLC", title: "Member" }, { name: "RAYBURN, WILLIAM W., IV" }, { name: "Goff, John L., Jr." }] } } }]);
    const r = await openSosData.fetch(JSON.stringify(["FL", "PUBLIX", "1"]));
    expect(r.company.address).toBe("3300 PUBLIX PKWY, LAKELAND, FL, 33811");
    expect(r.directors).toMatchObject({ items: [{ name: "MERRIANN M. METZ" }, { name: "HOLDCO, LLC" }, { name: "WILLIAM W. RAYBURN IV" }, { name: "John L. Goff Jr." }] });
  });
  it("OpenSOSData: pays for a live lookup only when the saved answer is over a week old", async () => {
    const answer = (dataAsOf: string) => ({ body: { success: true, cost: 0, dataAsOf, data: { entityName: "X", entityId: "1", status: "Active" } } });
    const sent = () => calls.map((c) => JSON.parse(String(c.init.body)).cache_preference);
    stub(["opensosdata", answer(new Date().toISOString())]);
    await openSosData.fetch(JSON.stringify(["DE", "X", "1"]));
    expect(sent()).toEqual(["cache_first"]);
    stub(["opensosdata", answer("2026-01-01T00:00:00Z")]);
    await openSosData.fetch(JSON.stringify(["DE", "X", "1"]));
    expect(sent()).toEqual(["cache_first", "cache_first", "live_only"]);
  });
  it("OpenSOSData: an unknown company is an empty result, not an error", async () => {
    stub(["opensosdata", { status: 404 }]);
    expect((await openSosData.search({ name: "Nope", country: "US", region: "DE" })).candidates).toEqual([]);
  });
  it.each([[401, "Companies House refused the API key"], [402, "Companies House has no lookups left on this account"]])("GLEIF stands in on status %i, and says why", async (status, reason) => {
    stub(["company-information", { status }], ["gleif", { body: { data: [] } }]);
    expect(await searchRegistry({ name: "Tesco", country: "GB" })).toMatchObject({ source: "GLEIF", standInReason: reason });
  });
  it("never says a company has no record when the registry was not searched", async () => {
    const vendorOf = (registrySource: string | null) => liveSources({ registrySource, registryRef: null, country: "GB" }).registry();
    await expect(vendorOf("gleif")).rejects.toThrow("could not be searched");
    expect(await vendorOf(null)).toBeNull();
  });
  it("Didit: a missing officer section is a failure, a pending one too", async () => {
    const r = { data_resolved: true, company_name: "X LLC", registry_status: "active", officers: [] };
    stub(["select", { body: { kyb_registry: { ...r, registry_data: { section_errors: { officers: { status_code: 500 } } } } } }, { body: { kyb_registry: { ...r, data_resolved: false } } }]);
    expect((await diditLite.fetch("k")).directors.status).toBe("failed");
    await expect(diditLite.fetch("k")).rejects.toThrow("still fetching");
  });
  it("picks the registry by country, and GLEIF stands in without a key", () => {
    expect(registryFor("FR").source.id).toBe("didit");
    vi.stubEnv("COMPANIES_HOUSE_API_KEY", "");
    expect(registryFor("GB")).toMatchObject({ source: { id: "gleif" }, standsInFor: "Companies House" });
  });
  it("GLEIF: no parent is not an error", async () => {
    const child = { id: "L2", attributes: { entity: { legalName: { name: "Child" } } } };
    stub(["parent", { status: 404 }], ["direct-children", { body: { data: [child] } }]);
    expect((await fetchGroup({ registrationNumber: null, lei: "L1" }, "GB"))?.relatives).toEqual([{ name: "Child", lei: "L2", relation: "child company" }]);
    expect(await fetchGroup({ registrationNumber: null, lei: null }, "GB")).toBeNull();
  });
});

describe("sanctions and news", () => {
  const vendor = { name: "Acme", country: "GB", registrationNumber: "12345", lei: null };
  const subjects = [{ name: "Acme", type: "company" as const, ownerPercent: null }, { name: "Jo Bloggs", type: "director" as const, ownerPercent: null }];
  const entity = (over = {}) => ({ id: "Q1", caption: "ACME", score: 0.6, datasets: ["us_ofac_sdn"], last_change: "2026-01-01", properties: { jurisdiction: ["gb"], registrationNumber: ["00012345"] }, ...over });
  it("confirms by ID, hides low scores, and never confirms a person", async () => {
    stub(["opensanctions", { body: { responses: { 0: { results: [entity(), entity({ id: "Q2", properties: {} })] }, 1: { results: [entity({ id: "Q3", score: 1 })] } } } }]);
    const { matches, costUsd } = await checkSanctions(vendor, subjects);
    expect(matches[0].lists).toEqual(["us_ofac_sdn"]);
    expect(matches.map((m) => [m.id, m.result])).toEqual([["acme:Q1", "confirmed"], ["jo-bloggs:Q3", "possible"]]);
    expect(costUsd).toBeCloseTo(0.156);
  });
  it("fails when one name has no answer", async () => {
    stub(["opensanctions", { body: { responses: { 0: { results: [] } } } }]);
    await expect(checkSanctions(vendor, subjects)).rejects.toThrow("every name");
  });
  it("reads articles once each and drops unsafe links", async () => {
    const a = (id: string, link: string) => ({ id, timestamp: "2026-04-06T01:10:53Z", headline: "H", body: "<p>Text <b>bold</b></p>", source_link: link });
    stub(["dilisense", { body: { news_exposures: { regulatory: { category: "regulatory", articles: [a("1", "https://www.n.example/1"), a("2", "javascript:alert(1)"), a("3", "https://n.example/world/2017/03/28/old-case/")] }, political: { category: "political", articles: [a("1", "https://www.n.example/1")] } } } }]);
    const { articles } = await fetchArticles("Acme", new Date("2026-12-30"));
    expect(articles).toEqual([{ id: "A1", date: "2026-04-06", publisher: "n.example", headline: "H", text: "Text bold", url: "https://www.n.example/1", sourceCategory: "regulatory" }]);
    expect(calls[0].url).toContain("start_date=2024-12-30");
  });
  it("shows list names, and leaves out company registers", async () => {
    stub(["catalog", { body: { datasets: [{ name: "us_ofac_sdn", title: "US OFAC SDN List", tags: ["list.sanction"] }, { name: "permid", title: "PermID", tags: ["sector.financial"] }] } }],
      ["match/sanctions", { body: { responses: { 0: { results: [entity({ datasets: ["us_ofac_sdn", "permid"] })] }, 1: { results: [] } } } }]);
    expect((await checkSanctions(vendor, subjects)).matches[0].lists).toEqual(["US OFAC SDN List"]);
  });
  it.each([["GRABTAXI HOLDINGS PTE. LTD.", "GRABTAXI HOLDINGS"], ["GLENCORE PLC", "GLENCORE"], ["Petrobras S.A.", "Petrobras"], ["Muster GmbH & Co. KG", "Muster"], ["Suryaketu Private Limited", "Suryaketu"],
    ["Tata Steel UK Limited", "Tata Steel UK"], ["AT&T Inc.", "AT&T"], ["Casas Bahia", "Casas Bahia"], ["Limited", "Limited"], ["AB Ltd", "AB Ltd"]])("searches news for %s as %s", (legal, name) => expect(newsName(legal)).toBe(name));
  it("says when the news source holds more articles than it sent", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    const a = (n: number, headline: string) => ({ id: `${n}`, timestamp: "2026-04-06T01:10:53Z", headline, body: "Acme", source_link: `https://n.example/${n}` });
    const from = () => liveSources({ registrySource: null, registryRef: null, country: "GB" }).news(vendor, []);
    stub(["dilisense", { body: { news_exposures: { regulatory: { category: "regulatory", hits: 1255, articles: [a(1, "Acme fined"), a(2, "Man found dead")] } } } }]);
    const some = await from();
    expect(some.events).toHaveLength(1);
    expect(some.partial).toContain("found 1,255 articles and sent 2");
    expect(some.partial).toContain("1 article was not judged");
    expect(some.unjudged).toBe(1);
    stub(["dilisense", { body: { news_exposures: { regulatory: { category: "regulatory", hits: 1, articles: [a(1, "Acme fined")] } } } }]);
    expect((await from()).partial).toBeNull();
  });
  it("says clearly that a source is not connected", async () => {
    vi.stubEnv("OPENSANCTIONS_API_KEY", "");
    await expect(checkSanctions(vendor, subjects)).rejects.toThrow("OpenSanctions is not connected yet");
  });
});
