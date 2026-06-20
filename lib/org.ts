import { prisma } from './db'

export async function getDefaultOrg() {
  return prisma.org.findFirst()
}

export async function getDefaultUser() {
  return prisma.appUser.findFirst()
}
