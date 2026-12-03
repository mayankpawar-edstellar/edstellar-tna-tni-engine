// Provider catalogue — shared by the server connectors and the browser config form.
// Pure data (no server-only imports) so the client can render provider-specific fields.
import { tx } from "@/lib/i18n/config";

export type HrisProvider = "workday" | "successfactors" | "bamboohr" | "rest";

export interface ProviderField {
  key: string;
  label: string;
  placeholder?: string;
  secret?: boolean; // stored encrypted; never echoed back to the browser
  optional?: boolean;
  options?: { value: string; label: string }[];
  help?: string;
}

export interface ProviderMeta {
  id: HrisProvider;
  name: string;
  blurb: string;
  fields: ProviderField[];
  /** HRIS field (flattened, dot-path) → engine field. Applied when no saved mapping exists. */
  defaultMap: Record<string, string>;
}

export const PROVIDERS: ProviderMeta[] = [
  {
    id: "workday",
    name: "Workday",
    blurb: tx("Pulls a Workday custom report via Report-as-a-Service (RaaS) as JSON, using an Integration System User."),
    fields: [
      { key: "reportUrl", label: tx("RaaS report URL"), placeholder: "https://wd2-impl-services1.workday.com/ccx/service/customreport2/<tenant>/<owner>/<report>?format=json", help: tx("The report's JSON web-service URL. Include only active workers in the report's filter.") },
      { key: "username", label: tx("Integration user"), placeholder: "ISU_TNA@tenant" },
      { key: "password", label: tx("Password"), secret: true },
    ],
    defaultMap: {
      Employee_ID: "employeeCode", Worker_ID: "employeeCode", Worker: "fullName", Legal_Name: "fullName", Preferred_Name: "fullName",
      Email_Address: "workEmail", "Email_-_Work": "workEmail", Work_Email: "workEmail",
      Supervisory_Organization: "department", Department: "department", Cost_Center: "businessUnit", Company: "businessUnit",
      Job_Profile: "jobRole", Business_Title: "jobRole", Job_Title: "jobRole",
      Management_Level: "jobLevel", Job_Level: "jobLevel", Grade: "jobLevel", Compensation_Grade: "jobLevel",
      Manager_ID: "manager", Manager_Employee_ID: "manager", Manager_Email: "manager",
      Location: "location", Worker_Type: "employmentType", Time_Type: "employmentType", Team: "team",
    },
  },
  {
    id: "successfactors",
    name: "SAP SuccessFactors",
    blurb: tx("Reads active users from the SuccessFactors OData v2 User entity (with manager expanded), paging automatically."),
    fields: [
      { key: "apiServer", label: tx("API server"), placeholder: "https://api4.successfactors.com", help: tx("Your data-centre API host (see SAP note 2215682).") },
      { key: "companyId", label: tx("Company ID"), placeholder: "ACMECORP" },
      { key: "username", label: tx("API user"), placeholder: "sfapi_tna" },
      { key: "password", label: tx("Password"), secret: true },
    ],
    defaultMap: {
      userId: "employeeCode", _fullName: "fullName", email: "workEmail", department: "department", division: "businessUnit",
      title: "jobRole", payGrade: "jobLevel", "manager.userId": "manager", location: "location", empId: "_skip",
    },
  },
  {
    id: "bamboohr",
    name: "BambooHR",
    blurb: tx("Runs a BambooHR custom report of current employees through the REST API with an API key."),
    fields: [
      { key: "subdomain", label: tx("Company subdomain"), placeholder: "acme", help: tx("The part before .bamboohr.com") },
      { key: "apiKey", label: tx("API key"), secret: true },
      { key: "extraFields", label: tx("Extra fields (optional)"), placeholder: "customGrade, customTeam", optional: true, help: tx("Comma-separated BambooHR field names to add to the report, e.g. a custom grade field.") },
    ],
    defaultMap: {
      employeeNumber: "employeeCode", displayName: "fullName", workEmail: "workEmail", department: "department", division: "businessUnit",
      jobTitle: "jobRole", supervisorEmail: "manager", location: "location", employmentHistoryStatus: "employmentType", id: "_skip",
    },
  },
  {
    id: "rest",
    name: tx("Other HRIS (REST / JSON)"),
    blurb: tx("Any HTTPS endpoint returning a JSON list of employees — e.g. an internal HR API or an iPaaS (Boomi, MuleSoft) feed."),
    fields: [
      { key: "url", label: tx("Endpoint URL"), placeholder: "https://hr.example.com/api/employees?status=active" },
      { key: "authType", label: tx("Authentication"), options: [{ value: "bearer", label: tx("Bearer token") }, { value: "basic", label: tx("Basic (user + password)") }, { value: "header", label: tx("Custom header") }, { value: "none", label: tx("None") }] },
      { key: "username", label: tx("Username / header name"), optional: true, help: tx("Basic auth username, or the header name (e.g. X-API-Key) for custom-header auth.") },
      { key: "token", label: tx("Token / password / header value"), secret: true, optional: true },
      { key: "dataPath", label: tx("Records path (optional)"), placeholder: "data.employees", optional: true, help: tx("Dot-path to the array in the response. Leave blank if the response is the array itself (or has a single array property).") },
      { key: "nextPath", label: tx("Next-page path (optional)"), placeholder: "links.next", optional: true, help: tx("Dot-path to the next page URL, for paginated APIs.") },
      { key: "statusField", label: tx("Status field (optional)"), placeholder: "employment.status", optional: true, help: tx("If the feed also lists leavers: the dot-path of the field holding employment status. Only matching records are imported.") },
      { key: "activeValues", label: tx("Active value(s) (optional)"), placeholder: "Active, On leave", optional: true, help: tx("Comma-separated status values that count as active (case-insensitive). Defaults to \"active\".") },
    ],
    defaultMap: {},
  },
];

export const providerMeta = (id: string) => PROVIDERS.find((p) => p.id === id);
