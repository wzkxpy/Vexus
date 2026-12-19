import type { Route } from './route'
import type { RouteTree } from './routeTree'

export interface CommunitySource {
  bgmId?: string
  vndbId?: string
}

export interface CommunityUpdate {
  source: CommunitySource
  revision: number
  routes: Route[]
  tree: RouteTree
}

export interface CommunityLogin {
  email: string
  password: string
}

export interface CommunityAccount {
  name: string
  expiresAt: number
  persistent: boolean
}

export interface CommunitySubmission {
  id: number
  title: string
  status: 'pending' | 'approved' | 'rejected'
  note: string
  reason: string | null
  created: string
}

export interface RouteContribution {
  routes: Route[]
  tree: RouteTree
  note: string
}
