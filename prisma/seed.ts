import { PrismaClient } from '../app/generated/prisma/client'
import { PrismaPg } from '@prisma/adapter-pg'
import 'dotenv/config'

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL! })
const prisma = new PrismaClient({ adapter })

async function main() {
  const org = await prisma.org.create({
    data: { name: 'Meridian Corp' },
  })

  const user = await prisma.appUser.create({
    data: {
      orgId: org.id,
      name: 'Asha Rao',
      email: 'asha@meridiancorp.in',
      role: 'finance_ops',
    },
  })

  const v1 = await prisma.vendor.create({
    data: {
      orgId: org.id,
      name: 'Meridian Textiles',
      gstin: '33AABCM4444Q1Z1',
      email: 'accounts@meridiantextiles.in',
      phone: '+91-9840012345',
    },
  })
  await prisma.vendorBankAccount.create({
    data: {
      vendorId: v1.id,
      bankName: 'State Bank of India',
      last4: '1234',
      ifsc: 'SBIN0001234',
      nickname: 'Primary',
      isPrimary: true,
    },
  })
  await prisma.vendorBankAccount.create({
    data: {
      vendorId: v1.id,
      bankName: 'HDFC Bank',
      last4: '5678',
      ifsc: 'HDFC0001234',
      nickname: 'Secondary',
      isPrimary: false,
    },
  })

  const v2 = await prisma.vendor.create({
    data: {
      orgId: org.id,
      name: 'Acme Packaging Pvt Ltd',
      gstin: '27AABCA1234F1Z5',
      email: 'billing@acmepackaging.com',
      phone: '+91-2222345678',
    },
  })
  await prisma.vendorBankAccount.create({
    data: {
      vendorId: v2.id,
      bankName: 'HDFC Bank',
      last4: '4521',
      ifsc: 'HDFC0001234',
      nickname: 'Primary',
      isPrimary: true,
    },
  })

  const v3 = await prisma.vendor.create({
    data: {
      orgId: org.id,
      name: 'CloudHost Technologies',
      email: 'finance@cloudhost.tech',
    },
  })
  await prisma.vendorBankAccount.create({
    data: {
      vendorId: v3.id,
      bankName: 'ICICI Bank',
      last4: '9988',
      ifsc: 'ICIC0001234',
      nickname: 'Primary',
      isPrimary: true,
    },
  })

  const v4 = await prisma.vendor.create({
    data: {
      orgId: org.id,
      name: 'Nova Office Supplies',
      email: 'accounts@novaoffice.in',
      phone: '+91-9900112233',
    },
  })
  await prisma.vendorBankAccount.create({
    data: {
      vendorId: v4.id,
      bankName: 'Axis Bank',
      last4: '3344',
      ifsc: 'UTIB0001234',
      nickname: 'Primary',
      isPrimary: true,
    },
  })

  const v5 = await prisma.vendor.create({
    data: {
      orgId: org.id,
      name: 'Evergreen Logistics',
      gstin: '29AABCE5678G1Z3',
      email: 'billing@evergreenlogistics.in',
    },
  })
  await prisma.vendorBankAccount.create({
    data: {
      vendorId: v5.id,
      bankName: 'Kotak Mahindra Bank',
      last4: '7755',
      ifsc: 'KKBK0001234',
      nickname: 'Primary',
      isPrimary: true,
    },
  })

  const v6 = await prisma.vendor.create({
    data: {
      orgId: org.id,
      name: 'Pinnacle Printers',
      email: 'accounts@pinnacleprinters.in',
    },
  })
  await prisma.vendorBankAccount.create({
    data: {
      vendorId: v6.id,
      bankName: 'Punjab National Bank',
      last4: '6621',
      ifsc: 'PUNB0001234',
      nickname: 'Primary',
      isPrimary: true,
    },
  })

  const v7 = await prisma.vendor.create({
    data: {
      orgId: org.id,
      name: 'BlueStar Chemicals',
      gstin: '06AABCB7890H1Z9',
      email: 'finance@bluestarchemicals.in',
      phone: '+91-1244567890',
    },
  })
  await prisma.vendorBankAccount.create({
    data: {
      vendorId: v7.id,
      bankName: 'Bank of Baroda',
      last4: '2211',
      ifsc: 'BARB0001234',
      nickname: 'Primary',
      isPrimary: true,
    },
  })

  const v8 = await prisma.vendor.create({
    data: {
      orgId: org.id,
      name: 'QuickCourier Express',
      email: 'accounts@quickcourier.in',
      phone: '+91-9988776655',
    },
  })
  await prisma.vendorBankAccount.create({
    data: {
      vendorId: v8.id,
      bankName: 'Yes Bank',
      last4: '4499',
      ifsc: 'YESB0001234',
      nickname: 'Primary',
      isPrimary: true,
    },
  })

  const companyAcct = await prisma.companyBankAccount.create({
    data: {
      orgId: org.id,
      bankName: 'HDFC Bank',
      accountLabel: 'Current Account',
      nickname: 'Operating Account',
      last4: '5667',
      ifsc: 'HDFC0000567',
      balance: BigInt(184250000),
      balanceAsOf: new Date('2026-06-17T18:40:00Z'),
    },
  })

  const statement = await prisma.bankStatement.create({
    data: {
      orgId: org.id,
      companyAcctId: companyAcct.id,
      periodLabel: 'Jun 2026',
      periodStart: new Date('2026-06-01'),
      periodEnd: new Date('2026-06-30'),
      source: 'csv',
    },
  })

  const inv1 = await prisma.invoice.create({
    data: {
      orgId: org.id,
      vendorId: v1.id,
      number: 'INV-1284',
      issueDate: new Date('2026-05-20'),
      dueDate: new Date('2026-06-10'),
      subtotal: BigInt(17796610),
      tax: BigInt(3203390),
      total: BigInt(21000000),
      amountPaid: BigInt(0),
      status: 'overdue',
      source: 'manual',
    },
  })

  const inv2 = await prisma.invoice.create({
    data: {
      orgId: org.id,
      vendorId: v1.id,
      number: 'INV-1301',
      issueDate: new Date('2026-06-05'),
      dueDate: new Date('2026-07-05'),
      subtotal: BigInt(7118644),
      tax: BigInt(1281356),
      total: BigInt(8400000),
      amountPaid: BigInt(0),
      status: 'unpaid',
      source: 'manual',
    },
  })

  const inv3 = await prisma.invoice.create({
    data: {
      orgId: org.id,
      vendorId: v2.id,
      number: 'INV-4521',
      issueDate: new Date('2026-06-02'),
      dueDate: new Date('2026-07-15'),
      subtotal: BigInt(3813559),
      tax: BigInt(686441),
      total: BigInt(4500000),
      amountPaid: BigInt(0),
      status: 'unpaid',
      source: 'manual',
    },
  })

  const inv4 = await prisma.invoice.create({
    data: {
      orgId: org.id,
      vendorId: v2.id,
      number: 'INV-4610',
      issueDate: new Date('2026-06-18'),
      dueDate: null,
      subtotal: BigInt(6144068),
      tax: BigInt(1105932),
      total: BigInt(7250000),
      amountPaid: BigInt(0),
      status: 'pending_review',
      source: 'upload',
    },
  })

  const inv5 = await prisma.invoice.create({
    data: {
      orgId: org.id,
      vendorId: v3.id,
      number: 'INV-5570',
      issueDate: new Date('2026-06-01'),
      dueDate: new Date('2026-06-15'),
      subtotal: BigInt(8135593),
      tax: BigInt(1464407),
      total: BigInt(9600000),
      amountPaid: BigInt(9600000),
      status: 'paid',
      paidVia: 'Statement · 15 Jun 2026',
      source: 'manual',
    },
  })

  const inv6 = await prisma.invoice.create({
    data: {
      orgId: org.id,
      vendorId: v4.id,
      number: 'INV-6701',
      issueDate: new Date('2026-06-10'),
      dueDate: new Date('2026-06-18'),
      subtotal: BigInt(1059322),
      tax: BigInt(190678),
      total: BigInt(1250000),
      amountPaid: BigInt(0),
      status: 'overdue',
      source: 'manual',
    },
  })

  const inv7 = await prisma.invoice.create({
    data: {
      orgId: org.id,
      vendorId: v5.id,
      number: 'INV-3344',
      issueDate: new Date('2026-05-28'),
      dueDate: new Date('2026-06-28'),
      subtotal: BigInt(2415254),
      tax: BigInt(434746),
      total: BigInt(2850000),
      amountPaid: BigInt(1425000),
      status: 'partially_paid',
      paidVia: 'Manual · 10 Jun 2026',
      source: 'manual',
    },
  })

  const inv8 = await prisma.invoice.create({
    data: {
      orgId: org.id,
      vendorId: v6.id,
      number: 'INV-7891',
      issueDate: new Date('2026-06-08'),
      dueDate: new Date('2026-07-08'),
      subtotal: BigInt(423729),
      tax: BigInt(76271),
      total: BigInt(500000),
      amountPaid: BigInt(0),
      status: 'unpaid',
      source: 'manual',
    },
  })

  const inv9 = await prisma.invoice.create({
    data: {
      orgId: org.id,
      vendorId: v7.id,
      number: 'INV-2201',
      issueDate: new Date('2026-06-03'),
      dueDate: new Date('2026-07-03'),
      subtotal: BigInt(5508474),
      tax: BigInt(991526),
      total: BigInt(6500000),
      amountPaid: BigInt(0),
      status: 'unpaid',
      source: 'manual',
    },
  })

  const inv10 = await prisma.invoice.create({
    data: {
      orgId: org.id,
      vendorId: v8.id,
      number: 'INV-9002',
      issueDate: new Date('2026-06-12'),
      dueDate: new Date('2026-06-25'),
      subtotal: BigInt(169492),
      tax: BigInt(30508),
      total: BigInt(200000),
      amountPaid: BigInt(0),
      status: 'unpaid',
      source: 'manual',
    },
  })

  const inv11 = await prisma.invoice.create({
    data: {
      orgId: org.id,
      vendorId: v3.id,
      number: 'INV-5544',
      issueDate: new Date('2026-05-15'),
      dueDate: new Date('2026-05-30'),
      subtotal: BigInt(5254237),
      tax: BigInt(945763),
      total: BigInt(6200000),
      amountPaid: BigInt(6200000),
      status: 'paid',
      paidVia: 'Statement · 02 Jun 2026',
      source: 'manual',
    },
  })

  const inv12 = await prisma.invoice.create({
    data: {
      orgId: org.id,
      vendorId: v4.id,
      number: 'INV-6655',
      issueDate: new Date('2026-05-20'),
      dueDate: new Date('2026-06-05'),
      subtotal: BigInt(847458),
      tax: BigInt(152542),
      total: BigInt(1000000),
      amountPaid: BigInt(1000000),
      status: 'paid',
      paidVia: 'Statement · 08 Jun 2026',
      source: 'manual',
    },
  })

  const txn1 = await prisma.bankTransaction.create({
    data: {
      orgId: org.id,
      statementId: statement.id,
      txnDate: new Date('2026-06-15'),
      description: 'NEFT-CLOUDHOST TECH-INV5570',
      amount: BigInt(9600000),
      direction: 'debit',
      matchState: 'confirmed',
    },
  })

  const txn2 = await prisma.bankTransaction.create({
    data: {
      orgId: org.id,
      statementId: statement.id,
      txnDate: new Date('2026-06-08'),
      description: 'NEFT-NOVA OFFICE SUPPLIES-INV6655',
      amount: BigInt(1000000),
      direction: 'debit',
      matchState: 'confirmed',
    },
  })

  const txn3 = await prisma.bankTransaction.create({
    data: {
      orgId: org.id,
      statementId: statement.id,
      txnDate: new Date('2026-06-18'),
      description: 'NEFT-MERIDIAN TEXTILES LTD-INV1284',
      amount: BigInt(21000000),
      direction: 'debit',
      matchState: 'suggested',
    },
  })

  const txn4 = await prisma.bankTransaction.create({
    data: {
      orgId: org.id,
      statementId: statement.id,
      txnDate: new Date('2026-06-17'),
      description: 'IMPS-ACME PACKAGING-INVOICE',
      amount: BigInt(4500000),
      direction: 'debit',
      matchState: 'suggested',
    },
  })

  const txn5 = await prisma.bankTransaction.create({
    data: {
      orgId: org.id,
      statementId: statement.id,
      txnDate: new Date('2026-06-16'),
      description: 'NEFT-BLUESTAR CHEM-INV2201',
      amount: BigInt(6500000),
      direction: 'debit',
      matchState: 'suggested',
    },
  })

  const txn6 = await prisma.bankTransaction.create({
    data: {
      orgId: org.id,
      statementId: statement.id,
      txnDate: new Date('2026-06-14'),
      description: 'IMPS-QUICKCOURIER EXP',
      amount: BigInt(200000),
      direction: 'debit',
      matchState: 'suggested',
    },
  })

  const txn7 = await prisma.bankTransaction.create({
    data: {
      orgId: org.id,
      statementId: statement.id,
      txnDate: new Date('2026-06-10'),
      description: 'NEFT-EVERGREEN LOG-PART PAYMENT',
      amount: BigInt(1425000),
      direction: 'debit',
      matchState: 'confirmed',
    },
  })

  const txn8 = await prisma.bankTransaction.create({
    data: {
      orgId: org.id,
      statementId: statement.id,
      txnDate: new Date('2026-06-05'),
      description: 'GST PAYMENT JUN 2026',
      amount: BigInt(12500000),
      direction: 'debit',
      matchState: 'ignored',
    },
  })

  const txn9 = await prisma.bankTransaction.create({
    data: {
      orgId: org.id,
      statementId: statement.id,
      txnDate: new Date('2026-06-01'),
      description: 'SALARY JUN 2026 PAYROLL',
      amount: BigInt(84500000),
      direction: 'debit',
      matchState: 'unmatched',
    },
  })

  const txn10 = await prisma.bankTransaction.create({
    data: {
      orgId: org.id,
      statementId: statement.id,
      txnDate: new Date('2026-06-03'),
      description: 'RENT JUN 2026 OFFICE',
      amount: BigInt(15000000),
      direction: 'debit',
      matchState: 'unmatched',
    },
  })

  const txn11 = await prisma.bankTransaction.create({
    data: {
      orgId: org.id,
      statementId: statement.id,
      txnDate: new Date('2026-06-02'),
      description: 'BANK CHARGES MAY 2026',
      amount: BigInt(295000),
      direction: 'debit',
      matchState: 'ignored',
    },
  })

  const txn12 = await prisma.bankTransaction.create({
    data: {
      orgId: org.id,
      statementId: statement.id,
      txnDate: new Date('2026-06-18'),
      description: 'NEFT-NOVA OFFICE-INV6701',
      amount: BigInt(1250000),
      direction: 'debit',
      matchState: 'suggested',
    },
  })

  await prisma.matchSuggestion.create({
    data: {
      txnId: txn1.id,
      invoiceId: inv5.id,
      confidence: 'high',
      reason: 'Name & amount matched',
      isAccepted: true,
    },
  })

  await prisma.matchSuggestion.create({
    data: {
      txnId: txn2.id,
      invoiceId: inv12.id,
      confidence: 'high',
      reason: 'Name & amount matched',
      isAccepted: true,
    },
  })

  await prisma.matchSuggestion.create({
    data: {
      txnId: txn3.id,
      invoiceId: inv1.id,
      confidence: 'high',
      reason: 'Name & amount matched',
      isAccepted: null,
    },
  })

  await prisma.matchSuggestion.create({
    data: {
      txnId: txn4.id,
      invoiceId: inv3.id,
      confidence: 'medium',
      reason: 'Amount matched · name unclear',
      isAccepted: null,
    },
  })

  await prisma.matchSuggestion.create({
    data: {
      txnId: txn5.id,
      invoiceId: inv9.id,
      confidence: 'high',
      reason: 'Name & amount matched',
      isAccepted: null,
    },
  })

  await prisma.matchSuggestion.create({
    data: {
      txnId: txn6.id,
      invoiceId: inv10.id,
      confidence: 'medium',
      reason: 'Amount matched · name unclear',
      isAccepted: null,
    },
  })

  await prisma.matchSuggestion.create({
    data: {
      txnId: txn7.id,
      invoiceId: inv7.id,
      confidence: 'high',
      reason: 'Name & amount matched',
      isAccepted: true,
    },
  })

  await prisma.matchSuggestion.create({
    data: {
      txnId: txn12.id,
      invoiceId: inv6.id,
      confidence: 'medium',
      reason: 'Amount matched · name unclear',
      isAccepted: null,
    },
  })

  await prisma.payment.create({
    data: {
      orgId: org.id,
      vendorId: inv5.vendorId,
      invoiceId: inv5.id,
      txnId: txn1.id,
      amount: BigInt(9600000),
      paidOn: new Date('2026-06-15'),
      recordedBy: user.id,
    },
  })

  await prisma.payment.create({
    data: {
      orgId: org.id,
      vendorId: inv12.vendorId,
      invoiceId: inv12.id,
      txnId: txn2.id,
      amount: BigInt(1000000),
      paidOn: new Date('2026-06-08'),
      recordedBy: user.id,
    },
  })

  await prisma.payment.create({
    data: {
      orgId: org.id,
      vendorId: inv7.vendorId,
      invoiceId: inv7.id,
      txnId: txn7.id,
      amount: BigInt(1425000),
      paidOn: new Date('2026-06-10'),
      recordedBy: user.id,
    },
  })

  await prisma.payment.create({
    data: {
      orgId: org.id,
      vendorId: inv11.vendorId,
      invoiceId: inv11.id,
      txnId: null,
      amount: BigInt(6200000),
      paidOn: new Date('2026-06-02'),
      recordedBy: user.id,
    },
  })

  await prisma.auditEvent.create({
    data: {
      orgId: org.id,
      actorId: user.id,
      kind: 'paid',
      entityType: 'invoice',
      entityId: inv5.id,
      message: 'Invoice INV-5570 from CloudHost Technologies marked Paid via statement match',
      createdAt: new Date('2026-06-19T08:00:00Z'),
    },
  })

  await prisma.auditEvent.create({
    data: {
      orgId: org.id,
      actorId: user.id,
      kind: 'bank',
      entityType: 'bank_account',
      entityId: v2.id,
      message: 'New bank account added for Acme Packaging Pvt Ltd',
      createdAt: new Date('2026-06-18T14:30:00Z'),
    },
  })

  await prisma.auditEvent.create({
    data: {
      orgId: org.id,
      actorId: user.id,
      kind: 'pending',
      entityType: 'invoice',
      entityId: inv4.id,
      message: 'Invoice INV-4610 from Acme Packaging Pvt Ltd uploaded — awaiting review',
      createdAt: new Date('2026-06-18T12:15:00Z'),
    },
  })

  await prisma.auditEvent.create({
    data: {
      orgId: org.id,
      actorId: user.id,
      kind: 'paid',
      entityType: 'invoice',
      entityId: inv12.id,
      message: 'Invoice INV-6655 from Nova Office Supplies marked Paid via statement match',
      createdAt: new Date('2026-06-08T10:00:00Z'),
    },
  })

  await prisma.auditEvent.create({
    data: {
      orgId: org.id,
      actorId: user.id,
      kind: 'vendor',
      entityType: 'vendor',
      entityId: v8.id,
      message: 'New vendor QuickCourier Express added',
      createdAt: new Date('2026-06-12T09:00:00Z'),
    },
  })

  console.log('Seed complete')
}

main()
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
