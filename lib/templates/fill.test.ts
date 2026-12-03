import { describe, expect, it } from "vitest";
import { strFromU8, unzipSync } from "fflate";
import { fillTemplate, pickTemplate, varsFor } from "./fill";
import { colName, tableToXlsx } from "@/lib/export/xlsx";
import { tableToCsv } from "@/lib/export/csv";
import { isOverdue } from "@/components/pipeline/status";

describe("templates", () => {
  const vars = varsFor({ name: "Hoppers Hut", category: "Restaurants", city: "Kandy" }, "Kavi");

  it("fills every placeholder", () => {
    expect(fillTemplate("Hi {business} team, {my_name} from {company}: {category} in {city}", vars)).toBe(
      "Hi Hoppers Hut team, Kavi from Nine Digits: restaurants in Kandy",
    );
  });

  it("uses friendly fallbacks for missing values and leaves unknown tokens alone", () => {
    const v = varsFor({ name: "X", category: "Cafés", city: null }, null);
    expect(fillTemplate("in {city}, from {my_name} {unknown}", v)).toBe("in your area, from the Nine Digits team {unknown}");
  });

  it("picks the variant that matches the website, else any for the channel", () => {
    const ts = [
      { id: "1", channel: "whatsapp", variant: "no_website" },
      { id: "2", channel: "whatsapp", variant: "has_website" },
      { id: "3", channel: "email", variant: "no_website" },
    ] as const;
    expect(pickTemplate([...ts], "whatsapp", true)?.id).toBe("2");
    expect(pickTemplate([...ts], "whatsapp", false)?.id).toBe("1");
    expect(pickTemplate([...ts], "email", true)?.id).toBe("3");
    expect(pickTemplate([], "email", true)).toBeNull();
  });
});

describe("exports", () => {
  const table = { headers: ["Name", "Score", "Note"], rows: [["=HYPERLINK(\"x\")", 74, "a & <b>"], ["Café \"Kopi\"", null, "line1\nline2"]] };

  it("names spreadsheet columns", () => {
    expect([colName(0), colName(25), colName(26), colName(701), colName(702)]).toEqual(["A", "Z", "AA", "ZZ", "AAA"]);
  });

  it("writes a valid XLSX package with inline strings (never formulas)", () => {
    const files = unzipSync(tableToXlsx(table, "Pipeline"));
    expect(Object.keys(files).sort()).toEqual(
      ["[Content_Types].xml", "_rels/.rels", "xl/_rels/workbook.xml.rels", "xl/styles.xml", "xl/workbook.xml", "xl/worksheets/sheet1.xml"].sort(),
    );
    const sheet = strFromU8(files["xl/worksheets/sheet1.xml"]);
    expect(sheet).toContain('<c r="A2" t="inlineStr"><is><t xml:space="preserve">=HYPERLINK(&quot;x&quot;)</t></is></c>');
    expect(sheet).toContain('<c r="B2"><v>74</v></c>');
    expect(sheet).toContain("a &amp; &lt;b&gt;");
    expect(sheet).not.toContain("<f>");
    expect(sheet).toContain('<autoFilter ref="A1:C3"/>');
    expect(strFromU8(files["xl/workbook.xml"])).toContain('<sheet name="Pipeline"');
  });

  it("CSV quotes, escapes and neutralises formulas", () => {
    const csv = tableToCsv(table);
    expect(csv.startsWith("﻿Name,Score,Note\r\n")).toBe(true);
    expect(csv).toContain(`"'=HYPERLINK(""x"")",74,a & <b>`);
    expect(csv).toContain(`"Café ""Kopi""",,"line1\nline2"`);
  });
});

describe("follow-ups", () => {
  const now = new Date("2026-06-10T12:00:00");
  it("is due today or earlier while the lead is open", () => {
    expect(isOverdue("2026-06-10T18:00:00", "Contacted", now)).toBe(true);
    expect(isOverdue("2026-06-01T09:00:00", "Replied", now)).toBe(true);
    expect(isOverdue("2026-06-11T09:00:00", "Contacted", now)).toBe(false);
    expect(isOverdue("2026-06-01T09:00:00", "Won", now)).toBe(false);
    expect(isOverdue(null, "New", now)).toBe(false);
  });
});
