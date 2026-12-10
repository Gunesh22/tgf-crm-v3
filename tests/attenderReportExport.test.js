import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import {
  buildAttenderMasterReportData,
  appendAttenderMasterSheet,
  appendPerAttenderSheets
} from "../src/features/admin/utils/attenderReportExport.js";

const getCallPurposeBucket = (c) => {
  const p = String(c?.callPurpose || "").toUpperCase().trim();
  if (p === "QUERY" || p === "REMINDER" || p === "SALES") return p;
  return "SALES";
};

const classifyCallStatus = (status) => {
  const s = String(status || "").toLowerCase().trim();
  if (["reg.done", "info given", "interested", "query", "reminder"].includes(s)) return "CONNECTED";
  if (["no answer", "busy", "switched off"].includes(s)) return "NOT_CONNECTED";
  return "OTHER";
};

const sanitizeSource = (v, fb = "Unspecified") => (v && String(v).trim() ? String(v).trim() : fb);
const sanitizeCalledFor = (v, fb = "Unspecified") => (v && String(v).trim() ? String(v).trim() : fb);

const attenders = [
  { id: "att-1", name: "Aarti", role: "attender" },
  { id: "att-2", name: "Bhanwar", role: "attender" },
  { id: "att-3", name: "ZeroCallsAttender", role: "attender" },
  { id: "admin-1", name: "Admin", role: "admin" }
];

const allAttempts = [
  {
    attenderId: "att-1",
    attenderName: "Aarti",
    contactId: "c1",
    callType: "incoming",
    callPurpose: "SALES",
    source: "WhatsApp",
    leadOrigin: "Instagram",
    calledFor: "Abhivyakti",
    status: "Reg.Done"
  },
  {
    attenderId: "att-1",
    attenderName: "Aarti",
    contactId: "c1",
    callType: "outgoing",
    callPurpose: "REMINDER",
    source: "WhatsApp",
    leadOrigin: "Instagram",
    calledFor: "Abhivyakti",
    status: "Reminder"
  },
  {
    attenderId: "att-1",
    attenderName: "Aarti",
    contactId: "c2",
    callType: "outgoing",
    callPurpose: "QUERY",
    source: "IVR",
    leadOrigin: "Facebook",
    calledFor: "Pragya",
    status: "No Answer"
  },
  {
    attenderId: "att-2",
    attenderName: "Bhanwar",
    contactId: "c3",
    callType: "outgoing",
    callPurpose: "SALES",
    source: "Khoji",
    leadOrigin: "Khoji",
    calledFor: "Abhivyakti",
    status: "Interested"
  },
  {
    attenderId: "admin",
    attenderName: "Admin",
    contactId: "c4",
    callType: "outgoing",
    callPurpose: "SALES",
    source: "Direct",
    leadOrigin: "Direct",
    calledFor: "Abhivyakti",
    status: "Info Given"
  }
];

const programRegistrationsList = [
  {
    contactId: "c1",
    contactName: "Ramesh Kumar",
    contactPhone: "9876543210",
    programName: "Abhivyakti Dec",
    leadOwnerId: "att-1",
    leadOwnerName: "Aarti",
    callType: "incoming",
    source: "DirectMismatchSource",
    leadOrigin: "Instagram",
    calledFor: "Abhivyakti",
    isSharedConversion: true,
    convertingAttenderId: "att-2",
    convertingAttenderName: "Bhanwar",
    timestamp: new Date("2026-12-05T10:30:00Z"),
    remark: "Paid via UPI"
  }
];

const { summaryRows, breakdownRows, attenderSheets } = buildAttenderMasterReportData({
  allAttempts,
  programRegistrationsList,
  attenders,
  getCallPurposeBucket,
  classifyCallStatus,
  sanitizeSource,
  sanitizeCalledFor
});

// Summary should have Aarti, Bhanwar, ZeroCallsAttender, and Grand Total (Admin excluded)
assert.equal(summaryRows.length, 4);
// Per-attender sheets should only include Aarti and Bhanwar (ZeroCallsAttender excluded)
assert.equal(attenderSheets.length, 2);
assert.deepEqual(
  attenderSheets.map((s) => s.attenderName),
  ["Aarti", "Bhanwar"]
);

const aarti = summaryRows.find((r) => r["Attender Name"] === "Aarti");
assert.equal(aarti["Total Calls"], 3);
assert.equal(aarti["Connected"], 2);
assert.equal(aarti["Not Connected"], 1);
assert.equal(aarti["Incoming Calls"], 1);
assert.equal(aarti["Outgoing Calls"], 2);
assert.equal(aarti["Sales Calls"], 1);
assert.equal(aarti["Query Calls"], 1);
assert.equal(aarti["Reminder Calls"], 1);
assert.equal(aarti["Unique Leads"], 2);
assert.equal(aarti["Reg.Done (Conversions)"], 1);
assert.equal(aarti["Shared Conversions"], 1);
assert.equal(aarti["Direct Conversions"], 0);
assert.equal(aarti["Incoming Conversions"], 1);
assert.equal(aarti["Outgoing Conversions"], 0);

const bhanwar = summaryRows.find((r) => r["Attender Name"] === "Bhanwar");
assert.equal(bhanwar["Total Calls"], 1);
assert.equal(bhanwar["Team Assists"], 1);
assert.equal(bhanwar["Reg.Done (Conversions)"], 0);

const grand = summaryRows.find((r) => r["Attender Name"] === "Grand Total");
assert.equal(grand["Total Calls"], 4);
assert.equal(grand["Unique Leads"], 3);
assert.equal(grand["Reg.Done (Conversions)"], 1);
assert.equal(grand["Team Assists"], 1);

// Breakdown should include all granular rows + attender subtotals + Grand Total
const aartiSubtotal = breakdownRows.find((r) => r["Attender Name"] === "Total — Aarti");
assert.ok(aartiSubtotal);
assert.equal(aartiSubtotal["Total Calls"], 3);
assert.equal(aartiSubtotal["Unique Leads"], 2);

const breakdownGrand = breakdownRows.find((r) => r["Attender Name"] === "Grand Total");
assert.ok(breakdownGrand);
assert.equal(breakdownGrand["Total Calls"], 4);

// Single-sheet workbook check
const wb = new ExcelJS.Workbook();
appendAttenderMasterSheet(wb, {
  tabName: "Attender Wise Report",
  startDate: "2026-12-01",
  endDate: "2026-12-10",
  summaryRows,
  breakdownRows
});

assert.equal(wb.worksheets.length, 1);
assert.equal(wb.worksheets[0].name, "Attender Wise Report");
const buf = await wb.xlsx.writeBuffer();
assert.ok(buf.byteLength > 0);

// Aarti's Incoming Sales table should match c1's registration to c1's actual call row (no 0-call row!)
const aartiIncomingSales = attenderSheets[0].incomingSalesRows.filter(
  (r) => r["Current Source"] !== "Total"
);
assert.equal(aartiIncomingSales.length, 1);
assert.equal(aartiIncomingSales[0]["Total Calls"], 1);
assert.equal(aartiIncomingSales[0]["Reg.Done (Conversions)"], 1);

// Strict reconciliation invariants for every non-zero attender sheet
const sumTableCol = (rows = [], colName) =>
  rows.filter((r) => r["Current Source"] !== "Total").reduce((acc, r) => acc + Number(r[colName] || 0), 0);

attenderSheets.forEach((sheet) => {
  const s = sheet.summaryRow;
  const totalCalls = s["Total Calls"];
  assert.equal(totalCalls, s["Incoming Calls"] + s["Outgoing Calls"]);
  assert.equal(totalCalls, s["Sales Calls"] + s["Query Calls"] + s["Reminder Calls"]);
  assert.equal(
    totalCalls,
    sumTableCol(sheet.incomingSalesRows, "Total Calls") +
      sumTableCol(sheet.incomingQueryRows, "Total Calls") +
      sumTableCol(sheet.incomingReminderRows, "Total Calls") +
      sumTableCol(sheet.outgoingSalesRows, "Total Calls") +
      sumTableCol(sheet.outgoingQueryRows, "Total Calls") +
      sumTableCol(sheet.outgoingReminderRows, "Total Calls")
  );
  assert.equal(totalCalls, sheet.callLogRows.length);
  assert.equal(s["Reg.Done (Conversions)"], s["Direct Conversions"] + s["Shared Conversions"]);
  assert.equal(s["Reg.Done (Conversions)"], s["Incoming Conversions"] + s["Outgoing Conversions"]);
  assert.equal(
    s["Reg.Done (Conversions)"],
    sumTableCol(sheet.incomingSalesRows, "Reg.Done (Conversions)") +
      sumTableCol(sheet.outgoingSalesRows, "Reg.Done (Conversions)")
  );
  assert.equal(
    s["Team Assists"],
    sumTableCol(sheet.incomingSalesRows, "Team Assists") +
      sumTableCol(sheet.outgoingSalesRows, "Team Assists")
  );
  assert.equal(s["Reg.Done (Conversions)"] + s["Team Assists"], sheet.registrationRows.length);
});

// Per-attender sheets workbook check (skips 0-call attenders)
const perWb = new ExcelJS.Workbook();
appendPerAttenderSheets(perWb, {
  startDate: "2026-12-01",
  endDate: "2026-12-10",
  attenderSheets
});
assert.equal(perWb.worksheets.length, 2);
assert.deepEqual(
  perWb.worksheets.map((s) => s.name),
  ["Aarti", "Bhanwar"]
);
assert.equal(
  perWb.worksheets[0].getRow(1).getCell(1).value,
  "Aarti"
);
// KPI Dashboard card row 1 label & value (merged 2 columns per card, decoupled from table widths)
assert.equal(perWb.worksheets[0].getRow(6).getCell(1).value, "Total Calls");
assert.equal(perWb.worksheets[0].getRow(7).getCell(1).value, 3);
assert.equal(perWb.worksheets[0].views[0].state, undefined);
// Numeric column K (Team Assists) should stay compact (<= 13), not inflated by KPI cards
assert.ok(perWb.worksheets[0].getColumn(11).width <= 13);

// Verify Incoming (Sales, Query, Reminder), Outgoing (Sales, Query, Reminder), Registrations, and Call Logs sections exist on Aarti's sheet
const aartiSheetText = [];
perWb.worksheets[0].eachRow((row) => {
  aartiSheetText.push(String(row.getCell(1).value || ""));
});
assert.ok(aartiSheetText.includes("2. INCOMING CALLS"));
assert.ok(aartiSheetText.includes("2A. Incoming — Sales"));
assert.ok(aartiSheetText.includes("2B. Incoming — Query"));
assert.ok(aartiSheetText.includes("2C. Incoming — Reminder"));
assert.ok(aartiSheetText.includes("3. OUTGOING CALLS"));
assert.ok(aartiSheetText.includes("3A. Outgoing — Sales"));
assert.ok(aartiSheetText.includes("3B. Outgoing — Query"));
assert.ok(aartiSheetText.includes("3C. Outgoing — Reminder"));
assert.ok(aartiSheetText.includes("4. Registrations (1)"));
assert.ok(aartiSheetText.includes("Ramesh Kumar"));
assert.ok(aartiSheetText.includes("5. CALL LOGS"));
assert.ok(aartiSheetText.includes("5. Call Logs (3)"));

// Bhanwar also gets the shared team-assist registration on his sheet
const bhanwarSheetText = [];
perWb.worksheets[1].eachRow((row) => {
  bhanwarSheetText.push(String(row.getCell(1).value || ""));
});
assert.ok(bhanwarSheetText.includes("4. Registrations (1)"));
assert.ok(bhanwarSheetText.includes("Ramesh Kumar"));

const perBuf = await perWb.xlsx.writeBuffer();
assert.ok(perBuf.byteLength > 0);

console.log("All attenderReportExport tests passed!");
