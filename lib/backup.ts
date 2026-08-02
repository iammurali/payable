import AdmZip from 'adm-zip'
import fs from 'fs'
import path from 'path'
import { prisma } from './db'
import { dataDir, uploadsDir } from './paths'

export interface BackupManifest {
  version: 'payable-v1'
  createdAt: string
  appVersion: string
  orgName: string
  summary: {
    vendors: number
    invoices: number
    bankStatements: number
    bankTransactions: number
    payments: number
    extractions: number
    uploadFiles: number
  }
}

function jsonReplacer(_key: string, value: any) {
  if (typeof value === 'bigint') {
    return { __type: 'BigInt', value: value.toString() }
  }
  if (value instanceof Date) {
    return { __type: 'Date', value: value.toISOString() }
  }
  return value
}

function jsonReviver(_key: string, value: any) {
  if (value && typeof value === 'object' && value.__type === 'BigInt') {
    return BigInt(value.value)
  }
  if (value && typeof value === 'object' && value.__type === 'Date') {
    return new Date(value.value)
  }
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(value)) {
    return new Date(value)
  }
  return value
}

export async function createBackupArchive(): Promise<{ buffer: Buffer; filename: string }> {
  const zip = new AdmZip()

  // 1. Fetch DB data
  const [
    orgs,
    appUsers,
    vendors,
    vendorBankAccounts,
    invoices,
    companyBankAccounts,
    bankStatements,
    payees,
    bankTransactions,
    matchSuggestions,
    payments,
    auditEvents,
    invoiceExtractions,
  ] = await Promise.all([
    prisma.org.findMany(),
    prisma.appUser.findMany(),
    prisma.vendor.findMany(),
    prisma.vendorBankAccount.findMany(),
    prisma.invoice.findMany(),
    prisma.companyBankAccount.findMany(),
    prisma.bankStatement.findMany(),
    prisma.payee.findMany(),
    prisma.bankTransaction.findMany(),
    prisma.matchSuggestion.findMany(),
    prisma.payment.findMany(),
    prisma.auditEvent.findMany(),
    prisma.invoiceExtraction.findMany(),
  ])

  const dbData = {
    orgs,
    appUsers,
    vendors,
    vendorBankAccounts,
    invoices,
    companyBankAccounts,
    bankStatements,
    payees,
    bankTransactions,
    matchSuggestions,
    payments,
    auditEvents,
    invoiceExtractions,
  }

  // 2. Gather upload files
  const uDir = uploadsDir()
  let uploadFilesCount = 0
  if (fs.existsSync(uDir)) {
    const files = fs.readdirSync(uDir)
    for (const f of files) {
      const fullPath = path.join(uDir, f)
      if (fs.statSync(fullPath).isFile()) {
        const fileData = fs.readFileSync(fullPath)
        zip.addFile(`uploads/${f}`, fileData)
        uploadFilesCount++
      }
    }
  }

  // 3. User settings if present
  const settingsFile = path.join(dataDir(), 'settings.json')
  if (fs.existsSync(settingsFile)) {
    zip.addFile('settings.json', fs.readFileSync(settingsFile))
  }

  // 4. Build Manifest
  const primaryOrg = orgs[0]?.name || 'Payable Organization'
  const manifest: BackupManifest = {
    version: 'payable-v1',
    createdAt: new Date().toISOString(),
    appVersion: '0.1.0',
    orgName: primaryOrg,
    summary: {
      vendors: vendors.length,
      invoices: invoices.length,
      bankStatements: bankStatements.length,
      bankTransactions: bankTransactions.length,
      payments: payments.length,
      extractions: invoiceExtractions.length,
      uploadFiles: uploadFilesCount,
    },
  }

  zip.addFile('manifest.json', Buffer.from(JSON.stringify(manifest, null, 2), 'utf8'))
  zip.addFile('data.json', Buffer.from(JSON.stringify(dbData, jsonReplacer, 2), 'utf8'))

  const dateStr = new Date().toISOString().split('T')[0]
  const filename = `payable-backup-${dateStr}.payable`
  const buffer = zip.toBuffer()

  return { buffer, filename }
}

export async function restoreBackupArchive(zipBuffer: Buffer): Promise<{ summary: BackupManifest['summary']; orgName: string }> {
  let zip: AdmZip
  try {
    zip = new AdmZip(zipBuffer)
  } catch {
    throw new Error('Invalid backup file. The archive could not be unpacked.')
  }

  const manifestEntry = zip.getEntry('manifest.json')
  const dataEntry = zip.getEntry('data.json')

  if (!manifestEntry || !dataEntry) {
    throw new Error('Corrupted backup file: missing manifest.json or data.json.')
  }

  const manifest: BackupManifest = JSON.parse(manifestEntry.getData().toString('utf8'))
  if (manifest.version !== 'payable-v1') {
    throw new Error(`Unsupported backup format version: ${manifest.version}`)
  }

  const dbData = JSON.parse(dataEntry.getData().toString('utf8'), jsonReviver)

  // Transactional database cleanup and restore
  await prisma.$transaction(async (tx) => {
    // Foreign key cleanup order (child tables first)
    await tx.matchSuggestion.deleteMany({})
    await tx.payment.deleteMany({})
    await tx.bankTransaction.deleteMany({})
    await tx.bankStatement.deleteMany({})
    await tx.companyBankAccount.deleteMany({})
    await tx.invoiceExtraction.deleteMany({})
    await tx.invoice.deleteMany({})
    await tx.payee.deleteMany({})
    await tx.vendorBankAccount.deleteMany({})
    await tx.vendor.deleteMany({})
    await tx.auditEvent.deleteMany({})
    await tx.appUser.deleteMany({})
    await tx.org.deleteMany({})

    // Populate tables in parent to child order
    if (dbData.orgs?.length) await tx.org.createMany({ data: dbData.orgs })
    if (dbData.appUsers?.length) await tx.appUser.createMany({ data: dbData.appUsers })
    if (dbData.vendors?.length) await tx.vendor.createMany({ data: dbData.vendors })
    if (dbData.vendorBankAccounts?.length) await tx.vendorBankAccount.createMany({ data: dbData.vendorBankAccounts })
    if (dbData.payees?.length) await tx.payee.createMany({ data: dbData.payees })
    if (dbData.invoices?.length) await tx.invoice.createMany({ data: dbData.invoices })
    if (dbData.invoiceExtractions?.length) await tx.invoiceExtraction.createMany({ data: dbData.invoiceExtractions })
    if (dbData.companyBankAccounts?.length) await tx.companyBankAccount.createMany({ data: dbData.companyBankAccounts })
    if (dbData.bankStatements?.length) await tx.bankStatement.createMany({ data: dbData.bankStatements })
    if (dbData.bankTransactions?.length) await tx.bankTransaction.createMany({ data: dbData.bankTransactions })
    if (dbData.payments?.length) await tx.payment.createMany({ data: dbData.payments })
    if (dbData.matchSuggestions?.length) await tx.matchSuggestion.createMany({ data: dbData.matchSuggestions })
    if (dbData.auditEvents?.length) await tx.auditEvent.createMany({ data: dbData.auditEvents })
  })

  // Restore uploaded files
  const uDir = uploadsDir()
  fs.mkdirSync(uDir, { recursive: true })

  const entries = zip.getEntries()
  for (const entry of entries) {
    if (!entry.isDirectory && entry.entryName.startsWith('uploads/')) {
      const fileName = path.basename(entry.entryName)
      if (fileName) {
        fs.writeFileSync(path.join(uDir, fileName), entry.getData())
      }
    }
  }

  // Restore settings.json if present
  const settingsEntry = zip.getEntry('settings.json')
  if (settingsEntry) {
    const dDir = dataDir()
    fs.mkdirSync(dDir, { recursive: true })
    fs.writeFileSync(path.join(dDir, 'settings.json'), settingsEntry.getData())
  }

  // Record audit event
  try {
    const org = await prisma.org.findFirst()
    if (org) {
      await prisma.auditEvent.create({
        data: {
          orgId: org.id,
          kind: 'backup.restore',
          entityType: 'system',
          message: `Restored backup archive created at ${manifest.createdAt}`,
        },
      })
    }
  } catch (err) {
    console.error('Failed to write restore audit event', err)
  }

  return { summary: manifest.summary, orgName: manifest.orgName }
}
