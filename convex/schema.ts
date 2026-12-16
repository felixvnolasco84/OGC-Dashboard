import { defineSchema } from "convex/server";
import { coreBudgetTables } from "./schemas/coreBudget";
import { invoiceTables } from "./schemas/invoices";
import { providersAndImportsTables } from "./schemas/providersAndImports";
import { bitacoraAndFinancialFlowsTables } from "./schemas/bitacoraAndFinancialFlows";
import { requisitionsAndTasksTables } from "./schemas/requisitionsAndTasks";
import { planosAndProgramaObraTables } from "./schemas/planosAndProgramaObra";
import { contractorsReportsAndAssistantTables } from "./schemas/contractorsReportsAndAssistant";
import { changeHistoryTables } from "./schemas/changeHistory";
import { workspaceTables } from "./schemas/workspaces";

export default defineSchema({
  ...workspaceTables,
  ...coreBudgetTables,
  ...invoiceTables,
  ...providersAndImportsTables,
  ...bitacoraAndFinancialFlowsTables,
  ...requisitionsAndTasksTables,
  ...planosAndProgramaObraTables,
  ...contractorsReportsAndAssistantTables,
  ...changeHistoryTables,
});
