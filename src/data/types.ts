/**
 * Typed shapes of each collection's record data. Money fields are integer minor units (cents).
 * Calendar dates are "YYYY-MM-DD". Every entity also carries `id` (added by the store).
 */
import type { Cadence, ISODate } from '@/lib/dates';
import type { Minor } from '@/lib/money';

export type WithId<T> = T & { id: string; _updatedAt?: number };

// ── Settings ────────────────────────────────────────────────────────────────
export type DepartmentId =
  | 'finance'
  | 'wealth'
  | 'business'
  | 'roblox'
  | 'projects'
  | 'tasks'
  | 'calendar'
  | 'notes'
  | 'goals'
  | 'habits'
  | 'time'
  | 'investments'
  | 'career'
  | 'learning'
  | 'ai'
  | 'life'
  | 'trackers'
  | 'insights';

export interface Settings {
  displayName: string;
  currency: string;
  timeZone: string;
  appearance: 'dark' | 'light' | 'system';
  enabledDepartments: DepartmentId[];
  sensitiveOnDashboard: boolean;
  onboarded: boolean;
  weekStartsMonday: boolean;
  devexRate: number; // USD per earned Robux (standard rate)
  devex18PlusRate: number;
  robuxValueRate: number; // estimated USD value per Robux for "estimated value" (defaults to DevEx rate)
  emergencyFundMonths: number;
  netWorthMilestones: Minor[];
  notifications: {
    bills: boolean;
    renewals: boolean;
    deadlines: boolean;
    events: boolean;
    budgets: boolean;
    milestones: boolean;
    roblox: boolean;
    business: boolean;
    goals: boolean;
    integrations: boolean;
    backups: boolean;
    leadDays: number;
  };
  lastBackupAt?: number | null;
  activeDashboardId?: string;
  /** Live prices widget symbols (market data only). */
  watchlist?: { symbol: string; kind: 'crypto' | 'stock' }[];
  /** Auto-categorization: payee text contains `match` → category. First match wins. */
  categoryRules?: { match: string; categoryId: string }[];
  /** Suggested transfer pairs the owner said are not transfers ("outId:inId"). */
  notTransferPairs?: string[];
}

export interface DashboardWidget {
  id: string;
  type: string;
  size: 'sm' | 'md' | 'lg' | 'xl';
  pinned?: boolean;
  config?: Record<string, unknown>;
}

export interface DashboardLayout {
  name: string;
  preset: string;
  widgets: DashboardWidget[];
  order?: number;
}

// ── Finance ─────────────────────────────────────────────────────────────────
export type AccountKind =
  | 'checking'
  | 'savings'
  | 'cash'
  | 'credit_card'
  | 'investment'
  | 'retirement'
  | 'personal_loan'
  | 'vehicle_loan'
  | 'other_asset'
  | 'other_liability';

export interface Account {
  name: string;
  kind: AccountKind;
  institution?: string;
  openingBalance: Minor; // for liabilities, a positive number means you owe that much
  openingDate: ISODate;
  includeInNetWorth: boolean;
  archived?: boolean;
  color?: string;
  notes?: string;
  creditLimit?: Minor;
  interestRate?: number; // APR %
  reconciledBalance?: Minor;
  reconciledAt?: ISODate;
}

export type TxKind = 'income' | 'expense' | 'transfer' | 'refund' | 'adjustment';

export interface TxSplit {
  categoryId: string;
  amount: Minor;
  note?: string;
}

export interface Transaction {
  date: ISODate;
  kind: TxKind;
  amount: Minor; // always positive; direction comes from kind (adjustment may be negative)
  accountId: string;
  toAccountId?: string; // transfers
  categoryId?: string;
  payee?: string;
  tags?: string[];
  notes?: string;
  splits?: TxSplit[];
  recurringId?: string;
  importHash?: string;
  /** Set on rows created by one CSV import, so the import can be reviewed or undone as a unit. */
  importBatch?: string;
  cleared?: boolean;
}

export interface Category {
  name: string;
  kind: 'income' | 'expense';
  color?: string;
  group?: string;
  archived?: boolean;
}

export interface Budget {
  categoryId: string;
  limit: Minor; // monthly
  rollover: boolean;
  startMonth?: string; // YYYY-MM
}

export interface Recurring {
  name: string;
  kind: 'income' | 'expense';
  amount: Minor;
  cadence: Cadence;
  startDate: ISODate;
  endDate?: ISODate | null;
  accountId?: string;
  categoryId?: string;
  isSubscription?: boolean;
  isBill?: boolean;
  active: boolean;
  lastPostedDate?: ISODate;
  cancelBy?: ISODate; // subscription cancellation reminder
  url?: string;
  notes?: string;
}

// ── Wealth ──────────────────────────────────────────────────────────────────
export type AssetClass = 'vehicle' | 'electronics' | 'computer' | 'property' | 'business' | 'collectible' | 'jewelry' | 'other';

export interface Asset {
  name: string;
  assetClass: AssetClass;
  value: Minor;
  valuationDate: ISODate;
  valuationMethod: 'manual' | 'estimated' | 'appraised';
  purchasePrice?: Minor;
  purchaseDate?: ISODate;
  includeInNetWorth: boolean;
  status: 'owned' | 'planned' | 'sold';
  warrantyUntil?: ISODate;
  serial?: string;
  location?: string;
  notes?: string;
  valuationHistory?: { date: ISODate; value: Minor }[];
}

export interface NetWorthSnapshot {
  date: ISODate;
  assets: Minor;
  liabilities: Minor;
  netWorth: Minor;
  liquid: Minor;
  breakdown: Record<string, Minor>;
  source: 'auto' | 'manual';
}

// ── Business ────────────────────────────────────────────────────────────────
export interface Business {
  name: string;
  kind: string;
  status: 'active' | 'paused' | 'archived';
  startDate?: ISODate;
  taxReserveRate: number; // 0-1
  monthlyRevenueTarget?: Minor;
  color?: string;
  notes?: string;
}

export type SaleStage = 'lead' | 'quoted' | 'pending' | 'active' | 'completed' | 'cancelled' | 'refunded';

export interface Sale {
  businessId: string;
  date: ISODate;
  item: string;
  productId?: string;
  customerId?: string;
  customer?: string;
  channel?: string;
  quantity: number;
  amount: Minor; // gross revenue
  fees: Minor; // transaction/platform fees
  cogs: Minor;
  refunded?: Minor;
  stage: SaleStage;
  notes?: string;
}

export type BizExpenseCategory = 'cogs' | 'advertising' | 'fees' | 'software' | 'contractors' | 'operating' | 'equipment' | 'tax' | 'other';

export interface BizExpense {
  businessId: string;
  date: ISODate;
  category: BizExpenseCategory;
  amount: Minor;
  vendor?: string;
  notes?: string;
}

export interface Product {
  businessId: string;
  name: string;
  kind: 'product' | 'service' | 'digital';
  sku?: string;
  price: Minor;
  cost: Minor;
  stock?: number;
  reorderLevel?: number;
  active: boolean;
}

export interface Customer {
  businessId: string;
  name: string;
  email?: string;
  notes?: string;
}

export interface Invoice {
  businessId: string;
  number: string;
  customer: string;
  issueDate: ISODate;
  dueDate: ISODate;
  amount: Minor;
  status: 'draft' | 'sent' | 'paid' | 'void';
  paidDate?: ISODate;
  notes?: string;
}

// ── Roblox ──────────────────────────────────────────────────────────────────
export interface RobloxGame {
  universeId: number;
  placeId?: number | null;
  name: string;
  role: 'owned' | 'competitor';
  tracking: boolean;
  projectId?: string;
  iconUrl?: string | null;
  notes?: string;
}

export type RobloxFinanceKind = 'earned' | 'pending' | 'ad_spend' | 'dev_payment' | 'commission' | 'dev_cost' | 'devex_cashout';

export interface RobloxFinance {
  date: ISODate;
  kind: RobloxFinanceKind;
  universeId?: number;
  robux: number;
  usd?: Minor; // realized USD (cash-outs, USD costs)
  notes?: string;
}

export interface RobloxMetric {
  universeId: number;
  date: ISODate;
  dau?: number;
  revenueRobux?: number;
  d1Retention?: number; // 0-1
  d7Retention?: number;
  avgSessionMin?: number;
  payerConversion?: number; // 0-1
  newUsers?: number;
  visits?: number;
  source: 'manual' | 'import' | 'open_cloud';
}

export interface Campaign {
  universeId?: number;
  name: string;
  channel: string;
  startDate: ISODate;
  endDate?: ISODate;
  budgetRobux?: number;
  spendUsd?: Minor;
  status: 'planned' | 'running' | 'done';
  result?: string;
}

// ── Development / productivity ──────────────────────────────────────────────
export type ProjectStatus = 'idea' | 'planning' | 'active' | 'paused' | 'shipped' | 'archived';

export interface Project {
  name: string;
  description?: string;
  kind: 'software' | 'game' | 'roblox' | 'business' | 'learning' | 'personal';
  status: ProjectStatus;
  priority: 'low' | 'medium' | 'high' | 'critical';
  repo?: string;
  stack?: string[];
  startDate?: ISODate;
  dueDate?: ISODate;
  color?: string;
  docsUrl?: string;
  universeId?: number;
  budget?: Minor;
}

export interface Milestone {
  projectId: string;
  title: string;
  dueDate?: ISODate;
  done: boolean;
  doneDate?: ISODate;
}

export type TaskStatus = 'backlog' | 'todo' | 'doing' | 'review' | 'done';

export interface Task {
  title: string;
  notes?: string;
  status: TaskStatus;
  priority: 'low' | 'medium' | 'high' | 'urgent';
  due?: ISODate;
  projectId?: string;
  parentId?: string;
  labels?: string[];
  kind: 'task' | 'bug' | 'feature' | 'chore';
  recurrence?: Cadence | null;
  completedAt?: number;
  estimateMin?: number;
  order?: number;
}

export interface Release {
  projectId: string;
  version: string;
  date: ISODate;
  notes?: string;
  url?: string;
}

export interface DevLogEntry {
  projectId: string;
  date: ISODate;
  kind: 'decision' | 'risk' | 'blocker' | 'dependency' | 'log' | 'expense';
  title: string;
  body?: string;
  status: 'open' | 'resolved';
  amount?: Minor;
}

export interface CalendarEvent {
  title: string;
  date: ISODate;
  endDate?: ISODate;
  startTime?: string; // HH:MM
  endTime?: string;
  allDay: boolean;
  kind: 'personal' | 'work' | 'deadline' | 'reminder' | 'shift' | 'other';
  location?: string;
  notes?: string;
  recurrence?: Cadence | null;
  uid?: string;
}

export interface Note {
  title: string;
  body: string;
  folder?: string;
  tags?: string[];
  favorite?: boolean;
  projectId?: string;
  taskIds?: string[];
  pinned?: boolean;
}

export interface Goal {
  title: string;
  area: 'financial' | 'business' | 'development' | 'education' | 'career' | 'personal' | 'roblox' | 'health';
  targetValue: number;
  currentValue: number;
  startValue?: number;
  unit: string; // "$", "%", "players", "hrs" ...
  startDate: ISODate;
  targetDate?: ISODate;
  status: 'active' | 'completed' | 'paused' | 'abandoned';
  milestones?: { title: string; value: number; done: boolean }[];
  completedAt?: ISODate;
  linked?: 'net_worth' | 'savings_rate' | 'none';
  notes?: string;
}

export interface Habit {
  name: string;
  schedule: 'daily' | 'weekdays' | 'weekly' | 'custom';
  days?: number[]; // 0=Sun..6=Sat for custom
  timesPerWeek?: number;
  color?: string;
  active: boolean;
  createdDate: ISODate;
}

export interface HabitLog {
  habitId: string;
  date: ISODate;
}

export interface TimeEntry {
  projectId?: string;
  taskId?: string;
  date: ISODate;
  minutes: number;
  kind: 'focus' | 'work' | 'study' | 'meeting';
  note?: string;
  startedAt?: number;
}

// ── AI operations ───────────────────────────────────────────────────────────
export interface AiTool {
  name: string;
  vendor: string;
  plan?: string;
  cost: Minor;
  cadence: Cadence;
  renewalDate?: ISODate;
  responsibilities?: string;
  status: 'active' | 'trial' | 'cancelled';
  notes?: string;
}

export interface Prompt {
  title: string;
  category: string;
  tags?: string[];
  body: string;
  favorite?: boolean;
  isTemplate?: boolean;
  projectId?: string;
  versions?: { body: string; at: number }[];
}

export interface AiSession {
  date: ISODate;
  tool: string;
  projectId?: string;
  minutes?: number;
  summary: string;
  deliverable?: string;
  quality?: number; // 1-5
  evaluation?: string;
  improvement?: string;
}

// ── Investments ─────────────────────────────────────────────────────────────
export interface Holding {
  symbol: string;
  name: string;
  assetType: 'stock' | 'etf' | 'crypto' | 'fund' | 'bond' | 'other';
  accountId?: string;
  priceSource: 'manual' | 'coingecko';
  coingeckoId?: string;
  manualPrice?: Minor; // per unit
  priceDate?: ISODate;
  lastPrice?: Minor;
  lastPriceAt?: number;
  lastPriceSource?: string;
}

export interface InvestmentTx {
  holdingId: string;
  date: ISODate;
  kind: 'buy' | 'sell' | 'dividend';
  quantity: number;
  price: Minor; // per unit (or total dividend for dividend)
  fees: Minor;
}

export interface WatchItem {
  symbol: string;
  assetType: Holding['assetType'];
  targetPrice?: Minor;
  notes?: string;
}

// ── Employment / education ──────────────────────────────────────────────────
export interface Employer {
  name: string;
  position: string;
  payType: 'hourly' | 'salary';
  rate: Minor; // hourly rate or annual salary
  overtimeMultiplier: number;
  overtimeThresholdWeekly: number;
  payFrequency: 'weekly' | 'biweekly' | 'semimonthly' | 'monthly';
  nextPayDate?: ISODate;
  estDeductionRate: number; // 0-1 estimate
  active: boolean;
  startDate?: ISODate;
  endDate?: ISODate;
}

export interface Shift {
  employerId: string;
  date: ISODate;
  hours: number;
  startTime?: string;
  endTime?: string;
  notes?: string;
}

export interface Paycheck {
  employerId: string;
  date: ISODate;
  periodStart?: ISODate;
  periodEnd?: ISODate;
  hours?: number;
  gross: Minor;
  net: Minor;
  notes?: string;
}

export interface Application {
  company: string;
  role: string;
  status: 'wishlist' | 'applied' | 'interview' | 'offer' | 'rejected' | 'accepted' | 'withdrawn';
  appliedDate?: ISODate;
  nextStep?: string;
  nextDate?: ISODate;
  url?: string;
  salary?: string;
  notes?: string;
}

export interface Course {
  title: string;
  provider?: string;
  subject: string;
  status: 'planned' | 'active' | 'completed' | 'dropped';
  progress: number; // 0-100
  url?: string;
  startDate?: ISODate;
  finishDate?: ISODate;
  objectives?: string;
}

export interface StudySession {
  date: ISODate;
  minutes: number;
  subject: string;
  courseId?: string;
  notes?: string;
  kind: 'study' | 'practice' | 'project' | 'assessment';
  score?: number;
}

export interface Skill {
  name: string;
  subject: string;
  level: number; // 0-5 self-assessed
  target: number;
  mastered: boolean; // only via explicit confirmation with evidence
  evidence?: string;
  gaps?: string;
  history?: { date: ISODate; level: number }[];
}

export interface Certification {
  name: string;
  issuer: string;
  date?: ISODate;
  expires?: ISODate;
  url?: string;
}

// ── Life ────────────────────────────────────────────────────────────────────
export interface DocumentRef {
  title: string;
  category: string;
  tags?: string[];
  link?: string;
  importantDate?: ISODate;
  expires?: ISODate;
  notes?: string;
}

export interface Wellness {
  date: ISODate;
  sleepHours?: number;
  exerciseMin?: number;
  weight?: number;
  mood?: number; // 1-5
  notes?: string;
}

export interface Contact {
  name: string;
  relation?: string;
  phone?: string;
  email?: string;
  birthday?: ISODate;
  notes?: string;
}

export interface ListDoc {
  name: string;
  kind: 'shopping' | 'checklist' | 'wishlist' | 'travel' | 'purchase';
  items: { id: string; text: string; done: boolean; price?: Minor }[];
}

export interface Maintenance {
  assetId?: string;
  title: string;
  date: ISODate;
  cost?: Minor;
  mileage?: number;
  nextDue?: ISODate;
  notes?: string;
}

// ── Custom tracking engine ──────────────────────────────────────────────────
export type TrackerFieldType = 'number' | 'currency' | 'text' | 'date' | 'percent' | 'boolean' | 'category' | 'duration' | 'rating' | 'link';

export interface TrackerField {
  key: string;
  label: string;
  type: TrackerFieldType;
  options?: string[];
  unit?: string;
}

export type TrackerAgg = 'sum' | 'avg' | 'count' | 'max' | 'min' | 'last';

export interface Tracker {
  name: string;
  workspace: string;
  icon?: string;
  color?: string;
  fields: TrackerField[];
  derived: { key: string; label: string; expr: string }[];
  target?: { field: string; value: number; period: 'day' | 'week' | 'month'; agg: TrackerAgg };
  chartField?: string;
  chartAgg?: TrackerAgg;
}

export interface TrackerEntry {
  trackerId: string;
  date: ISODate;
  values: Record<string, unknown>;
}

// ── System ──────────────────────────────────────────────────────────────────
export interface Alert {
  kind: string;
  severity: 'info' | 'positive' | 'warning' | 'critical';
  title: string;
  body?: string;
  createdAt: number;
  source: string;
  universeId?: number;
  read?: boolean;
  dismissed?: boolean;
}

export interface NotificationState {
  dismissed: Record<string, number>; // insight key -> dismissed at
  read: Record<string, number>;
}
