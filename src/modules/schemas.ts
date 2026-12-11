/**
 * Field schemas for every collection. One definition drives forms, CSV import/export and quick add.
 */
import { CADENCE_LABELS } from '@/lib/dates';
import { type FieldDef, type Option, dateDefault } from '@/components/crud/fields';
import { ACCOUNT_KIND_LABELS, isLiability } from '@/domain/finance';
import { STAGE_LABELS } from '@/domain/business';
import { DEFAULT_CATEGORIES } from '@/domain/finance';
import { store } from '@/data/store';
import type { Category } from '@/data/types';

const opts = (o: Record<string, string>): Option[] => Object.entries(o).map(([value, label]) => ({ value, label }));
export const CADENCE_OPTIONS = opts(CADENCE_LABELS);

export function categoryOptions(kind?: 'income' | 'expense'): Option[] {
  const stored = store.list<Category>('categories');
  const ids = new Set(stored.map((c) => c.id));
  return [...stored, ...DEFAULT_CATEGORIES.filter((c) => !ids.has(c.id))]
    .filter((c) => !c.archived && (!kind || c.kind === kind))
    .map((c) => ({ value: c.id, label: c.name }));
}

export const accountFields: FieldDef[] = [
  { key: 'name', label: 'Account name', type: 'text', required: true, placeholder: 'e.g. Everyday Checking' },
  { key: 'kind', label: 'Type', type: 'select', required: true, options: opts(ACCOUNT_KIND_LABELS), default: 'checking' },
  { key: 'institution', label: 'Institution', type: 'text' },
  { key: 'openingBalance', label: 'Opening balance', type: 'money', required: true, default: 0, allowNegative: true, hint: 'For cards and loans, enter the amount owed.' },
  { key: 'openingDate', label: 'Balance as of', type: 'date', required: true, default: dateDefault },
  { key: 'creditLimit', label: 'Credit limit', type: 'money', showIf: (d) => d.kind === 'credit_card' },
  { key: 'interestRate', label: 'Interest rate (APR %)', type: 'number', step: 0.01, showIf: (d) => typeof d.kind === 'string' && (isLiability(d.kind as never) || d.kind === 'savings') },
  { key: 'includeInNetWorth', label: 'Include in net worth', type: 'boolean', default: true },
  { key: 'color', label: 'Color', type: 'color', span: 2 },
  { key: 'notes', label: 'Notes', type: 'textarea' },
];

export const transactionFields = (): FieldDef[] => [
  { key: 'kind', label: 'Type', type: 'select', required: true, options: opts({ expense: 'Expense', income: 'Income', transfer: 'Transfer', refund: 'Refund', adjustment: 'Balance adjustment' }), default: 'expense' },
  { key: 'amount', label: 'Amount', type: 'money', required: true, allowNegative: false },
  { key: 'date', label: 'Date', type: 'date', required: true, default: dateDefault },
  { key: 'accountId', label: 'Account', type: 'ref', ref: 'accounts', required: true, refFilter: (r) => !r.archived },
  { key: 'toAccountId', label: 'To account', type: 'ref', ref: 'accounts', required: true, showIf: (d) => d.kind === 'transfer', refFilter: (r) => !r.archived },
  { key: 'payee', label: 'Payee / description', type: 'text', placeholder: 'e.g. Fresh Market' },
  { key: 'categoryId', label: 'Category', type: 'select', options: categoryOptions(), showIf: (d) => d.kind !== 'transfer' && d.kind !== 'adjustment' },
  { key: 'tags', label: 'Tags', type: 'tags' },
  { key: 'notes', label: 'Notes', type: 'textarea' },
];

export const budgetFields = (): FieldDef[] => [
  { key: 'categoryId', label: 'Category', type: 'select', required: true, options: categoryOptions('expense') },
  { key: 'limit', label: 'Monthly limit', type: 'money', required: true },
  { key: 'rollover', label: 'Roll over unused amounts', type: 'boolean', hint: 'Unspent (or overspent) amounts carry into next month.' },
];

export const recurringFields = (): FieldDef[] => [
  { key: 'name', label: 'Name', type: 'text', required: true },
  { key: 'kind', label: 'Type', type: 'select', required: true, options: opts({ expense: 'Expense / bill', income: 'Income' }), default: 'expense' },
  { key: 'amount', label: 'Amount', type: 'money', required: true },
  { key: 'cadence', label: 'Repeats', type: 'select', required: true, options: CADENCE_OPTIONS, default: 'monthly' },
  { key: 'startDate', label: 'Next / first due date', type: 'date', required: true, default: dateDefault },
  { key: 'endDate', label: 'End date', type: 'date' },
  { key: 'accountId', label: 'Account', type: 'ref', ref: 'accounts' },
  { key: 'categoryId', label: 'Category', type: 'select', options: categoryOptions() },
  { key: 'isSubscription', label: 'Subscription', type: 'boolean' },
  { key: 'isBill', label: 'Bill', type: 'boolean', default: true },
  { key: 'cancelBy', label: 'Cancellation reminder', type: 'date', showIf: (d) => !!d.isSubscription, hint: 'You will be reminded before this date.' },
  { key: 'active', label: 'Active', type: 'boolean', default: true },
  { key: 'url', label: 'Manage link', type: 'url' },
  { key: 'notes', label: 'Notes', type: 'textarea' },
];

export const categoryFields: FieldDef[] = [
  { key: 'name', label: 'Name', type: 'text', required: true },
  { key: 'kind', label: 'Type', type: 'select', required: true, options: opts({ expense: 'Expense', income: 'Income' }), default: 'expense' },
  { key: 'group', label: 'Group', type: 'text', placeholder: 'e.g. Essentials' },
  { key: 'color', label: 'Color', type: 'color', span: 2 },
  { key: 'archived', label: 'Archived (hidden from pickers)', type: 'boolean' },
];

export const ASSET_CLASS_LABELS = { vehicle: 'Vehicle', electronics: 'Electronics', computer: 'Computer / components', property: 'Property', business: 'Business ownership', collectible: 'Collectible / possession', jewelry: 'Jewelry', other: 'Other' };
export const assetFields: FieldDef[] = [
  { key: 'name', label: 'Name', type: 'text', required: true },
  { key: 'assetClass', label: 'Class', type: 'select', required: true, options: opts(ASSET_CLASS_LABELS), default: 'electronics' },
  { key: 'status', label: 'Status', type: 'select', required: true, options: opts({ owned: 'Owned', planned: 'Planned purchase', sold: 'Sold' }), default: 'owned' },
  { key: 'value', label: 'Current value', type: 'money', required: true, default: 0 },
  { key: 'valuationDate', label: 'Valued on', type: 'date', required: true, default: dateDefault },
  { key: 'valuationMethod', label: 'Valuation', type: 'select', required: true, options: opts({ manual: 'Manual', estimated: 'Estimated', appraised: 'Appraised' }), default: 'estimated' },
  { key: 'purchasePrice', label: 'Purchase price', type: 'money' },
  { key: 'purchaseDate', label: 'Purchase date', type: 'date' },
  { key: 'warrantyUntil', label: 'Warranty until', type: 'date' },
  { key: 'serial', label: 'Serial / model', type: 'text' },
  { key: 'includeInNetWorth', label: 'Include in net worth', type: 'boolean', default: true, hint: 'Turn off for items already counted elsewhere.' },
  { key: 'notes', label: 'Notes', type: 'textarea' },
];

export const businessFields: FieldDef[] = [
  { key: 'name', label: 'Business name', type: 'text', required: true },
  { key: 'kind', label: 'What it does', type: 'text', required: true, placeholder: 'e.g. Print-on-demand store' },
  { key: 'status', label: 'Status', type: 'select', required: true, options: opts({ active: 'Active', paused: 'Paused', archived: 'Archived' }), default: 'active' },
  { key: 'startDate', label: 'Started', type: 'date' },
  { key: 'taxReserveRate', label: 'Tax reserve', type: 'percent', default: 0.25, hint: 'Share of net profit to set aside (estimate).' },
  { key: 'monthlyRevenueTarget', label: 'Monthly revenue target', type: 'money' },
  { key: 'color', label: 'Color', type: 'color', span: 2 },
  { key: 'notes', label: 'Notes', type: 'textarea' },
];

export const saleFields = (businessId?: string): FieldDef[] => [
  { key: 'businessId', label: 'Business', type: 'ref', ref: 'businesses', required: true, default: businessId },
  { key: 'item', label: 'Item / description', type: 'text', required: true },
  { key: 'stage', label: 'Status', type: 'select', required: true, options: opts(STAGE_LABELS), default: 'completed' },
  { key: 'date', label: 'Date', type: 'date', required: true, default: dateDefault },
  { key: 'amount', label: 'Gross amount', type: 'money', required: true },
  { key: 'quantity', label: 'Quantity', type: 'number', default: 1, min: 0, numberType: 'int' },
  { key: 'fees', label: 'Fees', type: 'money', default: 0 },
  { key: 'cogs', label: 'Cost of goods', type: 'money', default: 0 },
  { key: 'refunded', label: 'Refunded amount', type: 'money', showIf: (d) => d.stage === 'refunded' || d.stage === 'completed' },
  { key: 'customer', label: 'Customer', type: 'text' },
  { key: 'channel', label: 'Channel', type: 'text', placeholder: 'e.g. Own site' },
  { key: 'notes', label: 'Notes', type: 'textarea' },
];

export const BIZ_EXPENSE_LABELS = { cogs: 'Cost of goods', advertising: 'Advertising', fees: 'Transaction fees', software: 'Software', contractors: 'Contractors', operating: 'Operating', equipment: 'Equipment', tax: 'Tax payment', other: 'Other' };
export const bizExpenseFields = (businessId?: string): FieldDef[] => [
  { key: 'businessId', label: 'Business', type: 'ref', ref: 'businesses', required: true, default: businessId },
  { key: 'category', label: 'Category', type: 'select', required: true, options: opts(BIZ_EXPENSE_LABELS), default: 'operating' },
  { key: 'amount', label: 'Amount', type: 'money', required: true },
  { key: 'date', label: 'Date', type: 'date', required: true, default: dateDefault },
  { key: 'vendor', label: 'Vendor', type: 'text' },
  { key: 'notes', label: 'Notes', type: 'textarea' },
];

export const productFields = (businessId?: string): FieldDef[] => [
  { key: 'businessId', label: 'Business', type: 'ref', ref: 'businesses', required: true, default: businessId },
  { key: 'name', label: 'Name', type: 'text', required: true },
  { key: 'kind', label: 'Type', type: 'select', required: true, options: opts({ product: 'Physical product', digital: 'Digital product', service: 'Service' }), default: 'product' },
  { key: 'sku', label: 'SKU', type: 'text' },
  { key: 'price', label: 'Price', type: 'money', required: true },
  { key: 'cost', label: 'Unit cost', type: 'money', default: 0 },
  { key: 'stock', label: 'In stock', type: 'number', numberType: 'int', showIf: (d) => d.kind === 'product' },
  { key: 'reorderLevel', label: 'Reorder at', type: 'number', numberType: 'int', showIf: (d) => d.kind === 'product' },
  { key: 'active', label: 'Active', type: 'boolean', default: true },
];

export const invoiceFields = (businessId?: string): FieldDef[] => [
  { key: 'businessId', label: 'Business', type: 'ref', ref: 'businesses', required: true, default: businessId },
  { key: 'number', label: 'Invoice #', type: 'text', required: true },
  { key: 'customer', label: 'Customer', type: 'text', required: true },
  { key: 'amount', label: 'Amount', type: 'money', required: true },
  { key: 'status', label: 'Status', type: 'select', required: true, options: opts({ draft: 'Draft', sent: 'Sent', paid: 'Paid', void: 'Void' }), default: 'sent' },
  { key: 'issueDate', label: 'Issued', type: 'date', required: true, default: dateDefault },
  { key: 'dueDate', label: 'Due', type: 'date', required: true },
  { key: 'paidDate', label: 'Paid on', type: 'date', showIf: (d) => d.status === 'paid' },
  { key: 'notes', label: 'Notes', type: 'textarea' },
];

export const customerFields = (businessId?: string): FieldDef[] => [
  { key: 'businessId', label: 'Business', type: 'ref', ref: 'businesses', required: true, default: businessId },
  { key: 'name', label: 'Name', type: 'text', required: true },
  { key: 'email', label: 'Email', type: 'text' },
  { key: 'notes', label: 'Notes', type: 'textarea' },
];

export const ROBLOX_FIN_LABELS = { earned: 'Earned Robux', pending: 'Pending Robux', ad_spend: 'Advertising spend', dev_payment: 'Developer payment', commission: 'Commission', dev_cost: 'Development cost', devex_cashout: 'DevEx cash-out' };
export const robloxFinanceFields: FieldDef[] = [
  { key: 'kind', label: 'Type', type: 'select', required: true, options: opts(ROBLOX_FIN_LABELS), default: 'earned' },
  { key: 'date', label: 'Date', type: 'date', required: true, default: dateDefault },
  { key: 'universeId', label: 'Game (universe ID)', type: 'number', numberType: 'int', hint: 'Optional — leave blank for studio-wide.' },
  { key: 'robux', label: 'Robux', type: 'number', numberType: 'int', required: true, min: 0 },
  { key: 'usd', label: 'USD amount', type: 'money', hint: 'Actual cash received (cash-outs) or USD cost.', showIf: (d) => d.kind === 'devex_cashout' || d.kind === 'dev_cost' || d.kind === 'dev_payment' || d.kind === 'commission' },
  { key: 'notes', label: 'Notes', type: 'textarea' },
];

export const robloxMetricFields: FieldDef[] = [
  { key: 'universeId', label: 'Universe ID', type: 'number', numberType: 'int', required: true },
  { key: 'date', label: 'Date', type: 'date', required: true, default: dateDefault },
  { key: 'dau', label: 'Daily active users', type: 'number', numberType: 'int' },
  { key: 'revenueRobux', label: 'Revenue (Robux)', type: 'number', numberType: 'int' },
  { key: 'newUsers', label: 'New users', type: 'number', numberType: 'int' },
  { key: 'visits', label: 'Visits', type: 'number', numberType: 'int' },
  { key: 'd1Retention', label: 'D1 retention', type: 'percent' },
  { key: 'd7Retention', label: 'D7 retention', type: 'percent' },
  { key: 'avgSessionMin', label: 'Avg session (min)', type: 'number', step: 0.1 },
  { key: 'payerConversion', label: 'Payer conversion', type: 'percent' },
  { key: 'source', label: 'Source', type: 'select', options: opts({ manual: 'Manual entry', import: 'Imported', open_cloud: 'Open Cloud' }), default: 'manual', required: true },
];

export const campaignFields: FieldDef[] = [
  { key: 'name', label: 'Campaign', type: 'text', required: true },
  { key: 'universeId', label: 'Universe ID', type: 'number', numberType: 'int' },
  { key: 'channel', label: 'Channel', type: 'text', required: true, placeholder: 'Sponsored, ads, social…' },
  { key: 'status', label: 'Status', type: 'select', required: true, options: opts({ planned: 'Planned', running: 'Running', done: 'Done' }), default: 'planned' },
  { key: 'startDate', label: 'Start', type: 'date', required: true, default: dateDefault },
  { key: 'endDate', label: 'End', type: 'date' },
  { key: 'budgetRobux', label: 'Budget (Robux)', type: 'number', numberType: 'int' },
  { key: 'spendUsd', label: 'Spend (USD)', type: 'money' },
  { key: 'result', label: 'Result / learnings', type: 'textarea' },
];

export const PROJECT_STATUS = { idea: 'Idea', planning: 'Planning', active: 'Active', paused: 'Paused', shipped: 'Shipped', archived: 'Archived' };
export const projectFields: FieldDef[] = [
  { key: 'name', label: 'Project name', type: 'text', required: true },
  { key: 'kind', label: 'Kind', type: 'select', required: true, options: opts({ software: 'Software', roblox: 'Roblox game', game: 'Other game', business: 'Business', learning: 'Learning', personal: 'Personal' }), default: 'software' },
  { key: 'status', label: 'Status', type: 'select', required: true, options: opts(PROJECT_STATUS), default: 'active' },
  { key: 'priority', label: 'Priority', type: 'select', required: true, options: opts({ low: 'Low', medium: 'Medium', high: 'High', critical: 'Critical' }), default: 'medium' },
  { key: 'description', label: 'Description', type: 'textarea' },
  { key: 'repo', label: 'Repository URL', type: 'url' },
  { key: 'docsUrl', label: 'Docs URL', type: 'url' },
  { key: 'stack', label: 'Tech stack', type: 'tags' },
  { key: 'startDate', label: 'Start', type: 'date', default: dateDefault },
  { key: 'dueDate', label: 'Target date', type: 'date' },
  { key: 'universeId', label: 'Roblox universe ID', type: 'number', numberType: 'int', showIf: (d) => d.kind === 'roblox' },
  { key: 'budget', label: 'Budget', type: 'money' },
  { key: 'color', label: 'Color', type: 'color', span: 2 },
];

export const TASK_STATUS = { backlog: 'Backlog', todo: 'To do', doing: 'In progress', review: 'Review', done: 'Done' };
export const TASK_PRIORITY = { urgent: 'Urgent', high: 'High', medium: 'Medium', low: 'Low' };
export const taskFields: FieldDef[] = [
  { key: 'title', label: 'Title', type: 'text', required: true, span: 2 },
  { key: 'status', label: 'Status', type: 'select', required: true, options: opts(TASK_STATUS), default: 'todo' },
  { key: 'priority', label: 'Priority', type: 'select', required: true, options: opts(TASK_PRIORITY), default: 'medium' },
  { key: 'due', label: 'Due', type: 'date' },
  { key: 'kind', label: 'Kind', type: 'select', required: true, options: opts({ task: 'Task', bug: 'Bug', feature: 'Feature', chore: 'Chore' }), default: 'task' },
  { key: 'projectId', label: 'Project', type: 'ref', ref: 'projects' },
  { key: 'recurrence', label: 'Repeats', type: 'select', options: CADENCE_OPTIONS },
  { key: 'labels', label: 'Labels', type: 'tags' },
  { key: 'estimateMin', label: 'Estimate (minutes)', type: 'number', numberType: 'int' },
  { key: 'notes', label: 'Notes', type: 'textarea' },
];

export const milestoneFields = (projectId?: string): FieldDef[] => [
  { key: 'projectId', label: 'Project', type: 'ref', ref: 'projects', required: true, default: projectId },
  { key: 'title', label: 'Milestone', type: 'text', required: true },
  { key: 'dueDate', label: 'Due', type: 'date' },
  { key: 'done', label: 'Completed', type: 'boolean' },
];

export const releaseFields = (projectId?: string): FieldDef[] => [
  { key: 'projectId', label: 'Project', type: 'ref', ref: 'projects', required: true, default: projectId },
  { key: 'version', label: 'Version', type: 'text', required: true, placeholder: 'v1.0.0' },
  { key: 'date', label: 'Date', type: 'date', required: true, default: dateDefault },
  { key: 'url', label: 'Link', type: 'url' },
  { key: 'notes', label: 'Release notes', type: 'textarea' },
];

export const devLogFields = (projectId?: string): FieldDef[] => [
  { key: 'projectId', label: 'Project', type: 'ref', ref: 'projects', required: true, default: projectId },
  { key: 'kind', label: 'Type', type: 'select', required: true, options: opts({ decision: 'Decision', risk: 'Risk', blocker: 'Blocker', dependency: 'Dependency', expense: 'Expense', log: 'Log entry' }), default: 'log' },
  { key: 'title', label: 'Title', type: 'text', required: true },
  { key: 'date', label: 'Date', type: 'date', required: true, default: dateDefault },
  { key: 'status', label: 'Status', type: 'select', required: true, options: opts({ open: 'Open', resolved: 'Resolved' }), default: 'open' },
  { key: 'amount', label: 'Amount', type: 'money', showIf: (d) => d.kind === 'expense' },
  { key: 'body', label: 'Details', type: 'textarea' },
];

export const eventFields: FieldDef[] = [
  { key: 'title', label: 'Title', type: 'text', required: true, span: 2 },
  { key: 'date', label: 'Date', type: 'date', required: true, default: dateDefault },
  { key: 'endDate', label: 'End date', type: 'date' },
  { key: 'allDay', label: 'All day', type: 'boolean' },
  { key: 'kind', label: 'Type', type: 'select', required: true, options: opts({ personal: 'Personal', work: 'Work', shift: 'Work shift', deadline: 'Deadline', reminder: 'Reminder', other: 'Other' }), default: 'personal' },
  { key: 'startTime', label: 'Start time', type: 'time', showIf: (d) => !d.allDay },
  { key: 'endTime', label: 'End time', type: 'time', showIf: (d) => !d.allDay },
  { key: 'recurrence', label: 'Repeats', type: 'select', options: CADENCE_OPTIONS },
  { key: 'location', label: 'Location', type: 'text' },
  { key: 'notes', label: 'Notes', type: 'textarea' },
];

export const GOAL_AREAS = { financial: 'Financial', business: 'Business', development: 'Development', roblox: 'Roblox', education: 'Education', career: 'Career', personal: 'Personal', health: 'Health' };
export const goalFields: FieldDef[] = [
  { key: 'title', label: 'Goal', type: 'text', required: true, span: 2 },
  { key: 'area', label: 'Area', type: 'select', required: true, options: opts(GOAL_AREAS), default: 'personal' },
  { key: 'status', label: 'Status', type: 'select', required: true, options: opts({ active: 'Active', paused: 'Paused', completed: 'Completed', abandoned: 'Abandoned' }), default: 'active' },
  { key: 'unit', label: 'Unit', type: 'text', required: true, default: '%', placeholder: '$, %, players, hours…', hint: 'Use "$" to enter money as dollars.' },
  { key: 'startValue', label: 'Starting value', type: 'number', default: 0 },
  { key: 'currentValue', label: 'Current value', type: 'number', required: true, default: 0 },
  { key: 'targetValue', label: 'Target value', type: 'number', required: true },
  { key: 'startDate', label: 'Start date', type: 'date', required: true, default: dateDefault },
  { key: 'targetDate', label: 'Target date', type: 'date' },
  { key: 'linked', label: 'Auto-update from', type: 'select', options: opts({ net_worth: 'Net worth (from your accounts and assets)' }), placeholder: 'Manual', hint: 'Linked goals read their current value from your data instead of manual updates.' },
  { key: 'notes', label: 'Notes', type: 'textarea' },
];

export const habitFields: FieldDef[] = [
  { key: 'name', label: 'Habit', type: 'text', required: true },
  { key: 'schedule', label: 'Schedule', type: 'select', required: true, options: opts({ daily: 'Every day', weekdays: 'Weekdays', weekly: 'X times per week', custom: 'Specific days' }), default: 'daily' },
  { key: 'timesPerWeek', label: 'Times per week', type: 'number', numberType: 'int', min: 1, max: 7, default: 3, showIf: (d) => d.schedule === 'weekly' },
  { key: 'days', label: 'Days', type: 'weekdays', span: 2, default: () => [1, 3, 5], showIf: (d) => d.schedule === 'custom' },
  { key: 'color', label: 'Color', type: 'color', span: 2 },
  { key: 'active', label: 'Active', type: 'boolean', default: true },
  { key: 'createdDate', label: 'Tracking since', type: 'date', required: true, default: dateDefault },
];

export const timeEntryFields: FieldDef[] = [
  { key: 'date', label: 'Date', type: 'date', required: true, default: dateDefault },
  { key: 'minutes', label: 'Minutes', type: 'number', numberType: 'int', required: true, min: 1 },
  { key: 'kind', label: 'Type', type: 'select', required: true, options: opts({ focus: 'Focus', work: 'Work', study: 'Study', meeting: 'Meeting' }), default: 'focus' },
  { key: 'projectId', label: 'Project', type: 'ref', ref: 'projects' },
  { key: 'note', label: 'Note', type: 'text', span: 2 },
];

export const noteFields: FieldDef[] = [
  { key: 'title', label: 'Title', type: 'text', required: true, span: 2 },
  { key: 'folder', label: 'Folder', type: 'text' },
  { key: 'projectId', label: 'Project', type: 'ref', ref: 'projects' },
  { key: 'tags', label: 'Tags', type: 'tags' },
  { key: 'body', label: 'Content (Markdown)', type: 'textarea', default: '' },
];

export const aiToolFields: FieldDef[] = [
  { key: 'name', label: 'Tool', type: 'text', required: true },
  { key: 'vendor', label: 'Vendor', type: 'text', required: true },
  { key: 'plan', label: 'Plan', type: 'text' },
  { key: 'status', label: 'Status', type: 'select', required: true, options: opts({ active: 'Active', trial: 'Trial', cancelled: 'Cancelled' }), default: 'active' },
  { key: 'cost', label: 'Cost', type: 'money', required: true, default: 0 },
  { key: 'cadence', label: 'Billing', type: 'select', required: true, options: CADENCE_OPTIONS, default: 'monthly' },
  { key: 'renewalDate', label: 'Next renewal', type: 'date' },
  { key: 'responsibilities', label: 'Assigned responsibilities', type: 'textarea' },
  { key: 'notes', label: 'Notes', type: 'textarea' },
];

export const promptFields: FieldDef[] = [
  { key: 'title', label: 'Title', type: 'text', required: true },
  { key: 'category', label: 'Category', type: 'text', required: true, default: 'General' },
  { key: 'tags', label: 'Tags', type: 'tags' },
  { key: 'projectId', label: 'Project', type: 'ref', ref: 'projects' },
  { key: 'favorite', label: 'Favorite', type: 'boolean' },
  { key: 'isTemplate', label: 'Template ({{variables}})', type: 'boolean' },
  { key: 'body', label: 'Prompt', type: 'textarea', required: true },
];

export const aiSessionFields: FieldDef[] = [
  { key: 'date', label: 'Date', type: 'date', required: true, default: dateDefault },
  { key: 'tool', label: 'Assistant', type: 'text', required: true },
  { key: 'projectId', label: 'Project', type: 'ref', ref: 'projects' },
  { key: 'minutes', label: 'Minutes', type: 'number', numberType: 'int' },
  { key: 'summary', label: 'What was done', type: 'textarea', required: true },
  { key: 'deliverable', label: 'Deliverable', type: 'text' },
  { key: 'quality', label: 'Quality (1–5)', type: 'rating' },
  { key: 'evaluation', label: 'Evaluation notes', type: 'textarea' },
  { key: 'improvement', label: 'Workflow improvement', type: 'textarea' },
];

export const holdingFields: FieldDef[] = [
  { key: 'symbol', label: 'Symbol', type: 'text', required: true, placeholder: 'VTI, AAPL, BTC…' },
  { key: 'name', label: 'Name', type: 'text', required: true },
  { key: 'assetType', label: 'Type', type: 'select', required: true, options: opts({ stock: 'Stock', etf: 'ETF', crypto: 'Crypto', fund: 'Fund', bond: 'Bond', other: 'Other' }), default: 'etf' },
  { key: 'accountId', label: 'Held in account', type: 'ref', ref: 'accounts', refFilter: (r) => r.kind === 'investment' || r.kind === 'retirement', hint: 'Linking prevents double counting in net worth.' },
  { key: 'priceSource', label: 'Price source', type: 'select', required: true, options: opts({ manual: 'Manual', coingecko: 'CoinGecko (crypto, delayed)' }), default: 'manual' },
  { key: 'coingeckoId', label: 'CoinGecko id', type: 'text', placeholder: 'bitcoin', showIf: (d) => d.priceSource === 'coingecko' },
  { key: 'manualPrice', label: 'Price per unit', type: 'money' },
  { key: 'priceDate', label: 'Price as of', type: 'date', default: dateDefault },
];

export const investmentTxFields = (holdingId?: string): FieldDef[] => [
  { key: 'holdingId', label: 'Holding', type: 'ref', ref: 'holdings', refLabel: 'symbol', required: true, default: holdingId },
  { key: 'kind', label: 'Type', type: 'select', required: true, options: opts({ buy: 'Buy', sell: 'Sell', dividend: 'Dividend' }), default: 'buy' },
  { key: 'date', label: 'Date', type: 'date', required: true, default: dateDefault },
  { key: 'quantity', label: 'Quantity', type: 'number', required: true, min: 0, default: 0 },
  { key: 'price', label: 'Price per unit (total for dividends)', type: 'money', required: true },
  { key: 'fees', label: 'Fees', type: 'money', default: 0 },
];

export const watchFields: FieldDef[] = [
  { key: 'symbol', label: 'Symbol', type: 'text', required: true },
  { key: 'assetType', label: 'Type', type: 'select', required: true, options: opts({ stock: 'Stock', etf: 'ETF', crypto: 'Crypto', fund: 'Fund', bond: 'Bond', other: 'Other' }), default: 'stock' },
  { key: 'targetPrice', label: 'Target price', type: 'money' },
  { key: 'notes', label: 'Notes', type: 'textarea' },
];

export const employerFields: FieldDef[] = [
  { key: 'name', label: 'Employer', type: 'text', required: true },
  { key: 'position', label: 'Position', type: 'text', required: true },
  { key: 'payType', label: 'Pay type', type: 'select', required: true, options: opts({ hourly: 'Hourly', salary: 'Salary' }), default: 'hourly' },
  { key: 'rate', label: 'Rate (hourly) or annual salary', type: 'money', required: true },
  { key: 'payFrequency', label: 'Pay frequency', type: 'select', required: true, options: opts({ weekly: 'Weekly', biweekly: 'Every 2 weeks', semimonthly: 'Twice a month', monthly: 'Monthly' }), default: 'biweekly' },
  { key: 'nextPayDate', label: 'Next payday', type: 'date' },
  { key: 'overtimeThresholdWeekly', label: 'Overtime after (hrs/week)', type: 'number', default: 40 },
  { key: 'overtimeMultiplier', label: 'Overtime multiplier', type: 'number', default: 1.5, step: 0.1 },
  { key: 'estDeductionRate', label: 'Estimated deductions', type: 'percent', default: 0.2, hint: 'An estimate only. Real deductions come from your paystubs.' },
  { key: 'active', label: 'Current job', type: 'boolean', default: true },
  { key: 'startDate', label: 'Start date', type: 'date' },
  { key: 'endDate', label: 'End date', type: 'date' },
];

export const shiftFields: FieldDef[] = [
  { key: 'employerId', label: 'Employer', type: 'ref', ref: 'employers', required: true },
  { key: 'date', label: 'Date', type: 'date', required: true, default: dateDefault },
  { key: 'hours', label: 'Hours', type: 'number', required: true, step: 0.25, min: 0, max: 24 },
  { key: 'startTime', label: 'Start', type: 'time' },
  { key: 'endTime', label: 'End', type: 'time' },
  { key: 'notes', label: 'Notes', type: 'text' },
];

export const paycheckFields: FieldDef[] = [
  { key: 'employerId', label: 'Employer', type: 'ref', ref: 'employers', required: true },
  { key: 'date', label: 'Pay date', type: 'date', required: true, default: dateDefault },
  { key: 'gross', label: 'Gross pay', type: 'money', required: true },
  { key: 'net', label: 'Take-home pay', type: 'money', required: true },
  { key: 'hours', label: 'Hours paid', type: 'number' },
  { key: 'periodStart', label: 'Period start', type: 'date' },
  { key: 'periodEnd', label: 'Period end', type: 'date' },
  { key: 'notes', label: 'Notes', type: 'text' },
];

export const applicationFields: FieldDef[] = [
  { key: 'company', label: 'Company', type: 'text', required: true },
  { key: 'role', label: 'Role', type: 'text', required: true },
  { key: 'status', label: 'Status', type: 'select', required: true, options: opts({ wishlist: 'Wishlist', applied: 'Applied', interview: 'Interviewing', offer: 'Offer', accepted: 'Accepted', rejected: 'Rejected', withdrawn: 'Withdrawn' }), default: 'applied' },
  { key: 'appliedDate', label: 'Applied', type: 'date', default: dateDefault },
  { key: 'nextStep', label: 'Next step', type: 'text' },
  { key: 'nextDate', label: 'Next step date', type: 'date' },
  { key: 'salary', label: 'Salary / rate', type: 'text' },
  { key: 'url', label: 'Posting URL', type: 'url' },
  { key: 'notes', label: 'Notes', type: 'textarea' },
];

export const SUBJECTS = ['Python', 'Linux', 'Software engineering', 'AI', 'Game development', 'Business', 'Entrepreneurship', 'Other'];
export const courseFields: FieldDef[] = [
  { key: 'title', label: 'Course', type: 'text', required: true },
  { key: 'provider', label: 'Provider', type: 'text' },
  { key: 'subject', label: 'Subject', type: 'text', required: true, default: 'Python' },
  { key: 'status', label: 'Status', type: 'select', required: true, options: opts({ planned: 'Planned', active: 'In progress', completed: 'Completed', dropped: 'Dropped' }), default: 'active' },
  { key: 'progress', label: 'Progress (%)', type: 'number', min: 0, max: 100, default: 0 },
  { key: 'url', label: 'Link', type: 'url' },
  { key: 'startDate', label: 'Started', type: 'date' },
  { key: 'finishDate', label: 'Finished', type: 'date' },
  { key: 'objectives', label: 'Learning objectives', type: 'textarea' },
];

export const studySessionFields: FieldDef[] = [
  { key: 'date', label: 'Date', type: 'date', required: true, default: dateDefault },
  { key: 'minutes', label: 'Minutes', type: 'number', numberType: 'int', required: true, min: 1 },
  { key: 'subject', label: 'Subject', type: 'text', required: true, default: 'Python' },
  { key: 'kind', label: 'Type', type: 'select', required: true, options: opts({ study: 'Study', practice: 'Practice', project: 'Project', assessment: 'Assessment' }), default: 'study' },
  { key: 'courseId', label: 'Course', type: 'ref', ref: 'courses', refLabel: 'title' },
  { key: 'score', label: 'Score (%)', type: 'number', showIf: (d) => d.kind === 'assessment' },
  { key: 'notes', label: 'Notes', type: 'textarea' },
];

export const skillFields: FieldDef[] = [
  { key: 'name', label: 'Skill', type: 'text', required: true },
  { key: 'subject', label: 'Subject', type: 'text', required: true },
  { key: 'level', label: 'Current level (0–5, self-assessed)', type: 'number', min: 0, max: 5, step: 1, default: 1 },
  { key: 'target', label: 'Target level', type: 'number', min: 0, max: 5, step: 1, default: 3 },
  { key: 'evidence', label: 'Evidence', type: 'textarea', hint: 'Projects, assessments, or results that demonstrate the skill.' },
  { key: 'gaps', label: 'Known gaps', type: 'textarea' },
];

export const certificationFields: FieldDef[] = [
  { key: 'name', label: 'Certification', type: 'text', required: true },
  { key: 'issuer', label: 'Issuer', type: 'text', required: true },
  { key: 'date', label: 'Earned', type: 'date' },
  { key: 'expires', label: 'Expires', type: 'date' },
  { key: 'url', label: 'Verification link', type: 'url' },
];

export const documentFields: FieldDef[] = [
  { key: 'title', label: 'Title', type: 'text', required: true },
  { key: 'category', label: 'Category', type: 'text', required: true, default: 'General' },
  { key: 'tags', label: 'Tags', type: 'tags' },
  { key: 'link', label: 'Reference link', type: 'url', hint: 'Link to where the document lives (e.g. your cloud drive). ZONA stores only the reference.' },
  { key: 'importantDate', label: 'Important date', type: 'date' },
  { key: 'expires', label: 'Expires', type: 'date' },
  { key: 'notes', label: 'Notes', type: 'textarea', hint: 'Do not store passwords, recovery codes or ID numbers here.' },
];

export const wellnessFields: FieldDef[] = [
  { key: 'date', label: 'Date', type: 'date', required: true, default: dateDefault },
  { key: 'sleepHours', label: 'Sleep (hours)', type: 'number', step: 0.25 },
  { key: 'exerciseMin', label: 'Exercise (minutes)', type: 'number', numberType: 'int' },
  { key: 'weight', label: 'Weight', type: 'number', step: 0.1 },
  { key: 'mood', label: 'Mood (1–5)', type: 'rating' },
  { key: 'notes', label: 'Notes', type: 'textarea' },
];

export const contactFields: FieldDef[] = [
  { key: 'name', label: 'Name', type: 'text', required: true },
  { key: 'relation', label: 'Relationship', type: 'text' },
  { key: 'phone', label: 'Phone', type: 'text' },
  { key: 'email', label: 'Email', type: 'text' },
  { key: 'birthday', label: 'Birthday', type: 'date' },
  { key: 'notes', label: 'Notes', type: 'textarea' },
];

export const maintenanceFields: FieldDef[] = [
  { key: 'title', label: 'Service', type: 'text', required: true },
  { key: 'assetId', label: 'Asset', type: 'ref', ref: 'assets' },
  { key: 'date', label: 'Date', type: 'date', required: true, default: dateDefault },
  { key: 'cost', label: 'Cost', type: 'money' },
  { key: 'mileage', label: 'Mileage', type: 'number', numberType: 'int' },
  { key: 'nextDue', label: 'Next due', type: 'date' },
  { key: 'notes', label: 'Notes', type: 'textarea' },
];
