import React from "react";
import { Page, Text, View, Document, StyleSheet } from "@react-pdf/renderer";

// Analytics summary PDF — same visual language as ReportDocument
// (Helvetica, navy header, section titles). Rendered client-side via
// PDFDownloadLink from the analytics page; no new dependency.
const styles = StyleSheet.create({
  page: {
    padding: 40,
    backgroundColor: "#ffffff",
    fontFamily: "Helvetica",
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    borderBottomWidth: 2,
    borderBottomColor: "#1a2e4a",
    paddingBottom: 15,
    marginBottom: 20,
  },
  orgTitle: {
    fontSize: 16,
    fontWeight: 900,
    color: "#1a2e4a",
  },
  subTitle: {
    fontSize: 10,
    color: "#4a5a7a",
    marginTop: 4,
  },
  reportTitle: {
    fontSize: 20,
    fontWeight: "bold",
    color: "#0f1117",
    marginTop: 10,
    marginBottom: 20,
    textAlign: "center",
    textTransform: "uppercase",
  },
  sectionTitle: {
    fontSize: 13,
    backgroundColor: "#1a2e4a",
    color: "#ffffff",
    padding: 5,
    marginBottom: 10,
    marginTop: 15,
  },
  infoBox: {
    flexDirection: "row",
    flexWrap: "wrap",
    marginBottom: 15,
    padding: 10,
    backgroundColor: "#f8fafc",
    borderWidth: 1,
    borderColor: "#e2e8f0",
  },
  infoCol: {
    width: "50%",
    marginBottom: 8,
  },
  label: {
    fontSize: 9,
    color: "#7a8aaa",
    textTransform: "uppercase",
  },
  value: {
    fontSize: 11,
    color: "#0f1117",
    fontWeight: "bold",
  },
  tableHeader: {
    flexDirection: "row",
    backgroundColor: "#e2e8f0",
    padding: 5,
  },
  tableRow: {
    flexDirection: "row",
    borderBottomWidth: 1,
    borderBottomColor: "#e2e8f0",
    padding: 5,
  },
  cell: {
    fontSize: 10,
    color: "#0f1117",
  },
  cellHead: {
    fontSize: 9,
    color: "#0f1117",
    fontWeight: "bold",
    textTransform: "uppercase",
  },
  note: {
    fontSize: 9,
    color: "#4a5a7a",
    marginTop: 10,
    lineHeight: 1.5,
  },
});

export type AnalyticsPdfRow = {
  label: string;
  open: number;
  overdue: number;
  resolved: number;
};

export type AnalyticsPdfOverdue = {
  id: string;
  title: string;
  severity: number;
  dueDate: string;
  daysOverdue: number;
};

export type AnalyticsPdfProps = {
  generatedDate: string;
  total: number;
  resolved: number;
  open: number;
  overdue: number;
  avgResolution: string;
  withinSla: string;
  slaTargets: { severity: number; label: string; targetDays: number; open: number; overdue: number }[];
  resolutionBySeverity: { severity: number; label: string; resolved: number; avgDays: string }[];
  workload: AnalyticsPdfRow[];
  overdueList: AnalyticsPdfOverdue[];
};

export function AnalyticsDocument(props: AnalyticsPdfProps) {
  const overdueShown = props.overdueList.slice(0, 20);
  return (
    <Document>
      <Page size="A4" style={styles.page}>
        <View style={styles.header}>
          <View>
            <Text style={styles.orgTitle}>IMAT FUTA</Text>
            <Text style={styles.subTitle}>Infrastructure Maintenance &amp; Assessment Team</Text>
          </View>
          <Text style={styles.subTitle}>{props.generatedDate}</Text>
        </View>

        <Text style={styles.reportTitle}>Analytics Summary</Text>

        <View style={styles.infoBox}>
          <View style={styles.infoCol}>
            <Text style={styles.label}>Total defects</Text>
            <Text style={styles.value}>{props.total}</Text>
          </View>
          <View style={styles.infoCol}>
            <Text style={styles.label}>Resolved</Text>
            <Text style={styles.value}>{props.resolved}</Text>
          </View>
          <View style={styles.infoCol}>
            <Text style={styles.label}>Open</Text>
            <Text style={styles.value}>{props.open}</Text>
          </View>
          <View style={styles.infoCol}>
            <Text style={styles.label}>Overdue</Text>
            <Text style={styles.value}>{props.overdue}</Text>
          </View>
          <View style={styles.infoCol}>
            <Text style={styles.label}>Average resolution time</Text>
            <Text style={styles.value}>{props.avgResolution}</Text>
          </View>
          <View style={styles.infoCol}>
            <Text style={styles.label}>Resolved within SLA</Text>
            <Text style={styles.value}>{props.withinSla}</Text>
          </View>
        </View>

        <Text style={styles.sectionTitle}>SLA targets &amp; overdue counts</Text>
        <View style={styles.tableHeader}>
          <Text style={[styles.cellHead, { width: "40%" }]}>Severity</Text>
          <Text style={[styles.cellHead, { width: "20%" }]}>Target days</Text>
          <Text style={[styles.cellHead, { width: "20%" }]}>Open</Text>
          <Text style={[styles.cellHead, { width: "20%" }]}>Overdue</Text>
        </View>
        {props.slaTargets.map((row) => (
          <View key={row.severity} style={styles.tableRow}>
            <Text style={[styles.cell, { width: "40%" }]}>{row.label}</Text>
            <Text style={[styles.cell, { width: "20%" }]}>{row.targetDays}</Text>
            <Text style={[styles.cell, { width: "20%" }]}>{row.open}</Text>
            <Text style={[styles.cell, { width: "20%" }]}>{row.overdue}</Text>
          </View>
        ))}

        <Text style={styles.sectionTitle}>Average resolution time by severity</Text>
        <View style={styles.tableHeader}>
          <Text style={[styles.cellHead, { width: "40%" }]}>Severity</Text>
          <Text style={[styles.cellHead, { width: "20%" }]}>Resolved</Text>
          <Text style={[styles.cellHead, { width: "40%" }]}>Average</Text>
        </View>
        {props.resolutionBySeverity.map((row) => (
          <View key={row.severity} style={styles.tableRow}>
            <Text style={[styles.cell, { width: "40%" }]}>{row.label}</Text>
            <Text style={[styles.cell, { width: "20%" }]}>{row.resolved}</Text>
            <Text style={[styles.cell, { width: "40%" }]}>{row.avgDays}</Text>
          </View>
        ))}

        <Text style={styles.sectionTitle}>Workload by officer</Text>
        <View style={styles.tableHeader}>
          <Text style={[styles.cellHead, { width: "40%" }]}>Officer</Text>
          <Text style={[styles.cellHead, { width: "20%" }]}>Open</Text>
          <Text style={[styles.cellHead, { width: "20%" }]}>Overdue</Text>
          <Text style={[styles.cellHead, { width: "20%" }]}>Resolved</Text>
        </View>
        {props.workload.map((row) => (
          <View key={row.label} style={styles.tableRow}>
            <Text style={[styles.cell, { width: "40%" }]}>{row.label}</Text>
            <Text style={[styles.cell, { width: "20%" }]}>{row.open}</Text>
            <Text style={[styles.cell, { width: "20%" }]}>{row.overdue}</Text>
            <Text style={[styles.cell, { width: "20%" }]}>{row.resolved}</Text>
          </View>
        ))}

        <Text style={styles.sectionTitle}>Overdue defects</Text>
        {overdueShown.length === 0 ? (
          <Text style={styles.note}>No overdue defects — everything is within its SLA target.</Text>
        ) : (
          <>
            <View style={styles.tableHeader}>
              <Text style={[styles.cellHead, { width: "18%" }]}>Tracking ID</Text>
              <Text style={[styles.cellHead, { width: "42%" }]}>Title</Text>
              <Text style={[styles.cellHead, { width: "20%" }]}>Due date</Text>
              <Text style={[styles.cellHead, { width: "20%" }]}>Days overdue</Text>
            </View>
            {overdueShown.map((row) => (
              <View key={row.id} style={styles.tableRow}>
                <Text style={[styles.cell, { width: "18%" }]}>{row.id}</Text>
                <Text style={[styles.cell, { width: "42%" }]}>{row.title}</Text>
                <Text style={[styles.cell, { width: "20%" }]}>{row.dueDate}</Text>
                <Text style={[styles.cell, { width: "20%" }]}>{row.daysOverdue}</Text>
              </View>
            ))}
            {props.overdueList.length > overdueShown.length && (
              <Text style={styles.note}>
                Showing the {overdueShown.length} most overdue of {props.overdueList.length} overdue defects.
                Download the analytics CSV for the full list.
              </Text>
            )}
          </>
        )}
      </Page>
    </Document>
  );
}
