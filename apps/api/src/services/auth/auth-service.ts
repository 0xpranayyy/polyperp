import { scryptSync, randomBytes, timingSafeEqual } from 'crypto';
import { nanoid } from 'nanoid';
import { verifyTypedData } from 'viem';
import { generateApiCredentials, AUTH_DOMAIN, AUTH_TYPES, buildAuthMessage } from '@polyperp/shared';
import type { User, UserProfile, UserSettings, SignupRequest, LoginRequest } from '@polyperp/shared';
import type { SqliteStore } from '../../db/sqlite';

const DEFAULT_SETTINGS: UserSettings = {
  defaultLeverage: 5,
  defaultMarginMode: 'isolated',
  notifications: { priceAlerts: true, liquidationWarnings: true, fillNotifications: true, fundingReminders: false, sounds: true },
  trading: { confirmOrders: true, showPnlInHeader: true, chartInterval: '1h', maxSlippagePct: 1, autoCancel: false },
  display: { compactMode: false, showFundingOverlay: true },
};

function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password: string, stored: string): boolean {
  const [salt, hash] = stored.split(':');
  const test = scryptSync(password, salt, 64).toString('hex');
  try {
    return timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(test, 'hex'));
  } catch {
    return false;
  }
}

export class AuthService {
  constructor(private db: SqliteStore) {}

  signup(req: SignupRequest): { user: UserProfile; token: string; apiKey: string; apiSecret: string } {
    if (this.db.getUserByEmail(req.email)) throw new Error('Email already registered');
    if (req.password.length < 8) throw new Error('Password must be at least 8 characters');

    const creds = generateApiCredentials();
    const user: User = {
      id: nanoid(),
      email: req.email.toLowerCase(),
      passwordHash: hashPassword(req.password),
      displayName: req.displayName,
      walletAddress: `0x${nanoid(40)}`,
      proxyWalletAddress: `0x${nanoid(40)}`,
      kycTier: 0,
      region: 'US',
      onboardingComplete: false,
      apiKey: creds.apiKey,
      apiSecret: creds.apiSecret,
      createdAt: new Date().toISOString(),
    };

    this.db.createUser(user, user.passwordHash);
    this.db.saveWallet({
      userId: user.id,
      balancePusd: 10000,
      availableBalance: 10000,
      marginUsed: 0,
      isolatedMargin: 0,
    });

    const token = nanoid(48);
    const expires = new Date(Date.now() + 30 * 86400000).toISOString();
    this.db.createSession(user.id, token, expires);

    return {
      user: this.db.toProfile(user),
      token,
      apiKey: creds.apiKey,
      apiSecret: creds.apiSecret,
    };
  }

  login(req: LoginRequest): { user: UserProfile; token: string; apiKey?: string; apiSecret?: string } {
    const user = this.db.getUserByEmail(req.email.toLowerCase());
    if (!user?.passwordHash || !verifyPassword(req.password, user.passwordHash)) {
      throw new Error('Invalid email or password');
    }

    const token = nanoid(48);
    const expires = new Date(Date.now() + 30 * 86400000).toISOString();
    this.db.createSession(user.id, token, expires);

    return {
      user: this.db.toProfile(user),
      token,
      apiKey: user.apiKey,
      apiSecret: user.apiSecret,
    };
  }

  resolveToken(token: string): User | undefined {
    const session = this.db.getSessionByToken(token);
    if (!session) return undefined;
    return this.db.getUserById(session.userId);
  }

  createNonce(address: string): string {
    const nonce = nanoid(32);
    this.db.saveAuthNonce(address, nonce, Date.now() + 5 * 60 * 1000);
    return nonce;
  }

  walletAuth(
    address: string,
    signature: `0x${string}`,
    timestamp: number,
  ): { user: UserProfile; token: string; apiKey?: string; apiSecret?: string; isNew: boolean } {
    const stored = this.db.getAuthNonce(address);
    if (!stored || stored.expires < Date.now()) throw new Error('Nonce expired — request a new one');
    if (Math.abs(Date.now() - timestamp) > 5 * 60 * 1000) throw new Error('Signature expired');

    const message = buildAuthMessage(stored.nonce);
    const valid = verifyTypedData({
      address: address as `0x${string}`,
      domain: AUTH_DOMAIN,
      types: AUTH_TYPES,
      primaryType: 'Auth',
      message: { message, nonce: stored.nonce, timestamp: BigInt(timestamp) },
      signature,
    });
    if (!valid) throw new Error('Invalid signature');

    this.db.deleteAuthNonce(address);

    let user = this.db.getUserByWalletAddress(address);
    let isNew = false;

    if (!user) {
      isNew = true;
      const creds = generateApiCredentials();
      const shortAddr = `${address.slice(0, 6)}...${address.slice(-4)}`;
      user = {
        id: nanoid(),
        email: `${address.toLowerCase()}@wallet.polyperp`,
        displayName: shortAddr,
        walletAddress: address,
        proxyWalletAddress: address,
        kycTier: 0,
        region: 'US',
        onboardingComplete: false,
        apiKey: creds.apiKey,
        apiSecret: creds.apiSecret,
        createdAt: new Date().toISOString(),
      };
      this.db.createUser(user);
      this.db.saveWallet({
        userId: user.id,
        balancePusd: 10000,
        availableBalance: 10000,
        marginUsed: 0,
        isolatedMargin: 0,
      });
    }

    const token = nanoid(48);
    const expires = new Date(Date.now() + 30 * 86400000).toISOString();
    this.db.createSession(user.id, token, expires);

    return {
      user: this.db.toProfile(user),
      token,
      apiKey: user.apiKey,
      apiSecret: user.apiSecret,
      isNew,
    };
  }

  getProfile(userId: string): UserProfile {
    const user = this.db.getUserById(userId);
    if (!user) throw new Error('User not found');
    return this.db.toProfile(user);
  }

  updateProfile(userId: string, patch: { displayName?: string; bio?: string; region?: string }): UserProfile {
    const user = this.db.getUserById(userId);
    if (!user) throw new Error('User not found');
    this.db.updateUser(userId, { ...user, ...patch });
    return this.getProfile(userId);
  }

  completeOnboarding(userId: string, kycTier: 0 | 1 | 2 = 1): UserProfile {
    const user = this.db.getUserById(userId);
    if (!user) throw new Error('User not found');
    this.db.updateUser(userId, { ...user, onboardingComplete: true, kycTier });
    return this.getProfile(userId);
  }

  getSettings(userId: string): UserSettings {
    return this.db.getUserSettings(userId);
  }

  updateSettings(userId: string, patch: Partial<UserSettings>): UserSettings {
    const current = this.db.getUserSettings(userId);
    const merged = {
      ...current,
      ...patch,
      notifications: { ...current.notifications, ...patch.notifications },
      trading: { ...current.trading, ...patch.trading },
      display: { ...current.display, ...patch.display },
    };
    this.db.setUserSettings(userId, merged);
    return merged;
  }

  getPortfolioStats(userId: string) {
    const wallet = this.db.getWallet(userId);
    const positions = this.db.getPositions(userId);
    const fills = this.db.getFills(userId);
    const totalPnl = positions.reduce((s, p) => s + p.unrealizedPnl, 0);
    const totalFees = fills.reduce((s, f) => s + f.fee, 0);
    const winRate = fills.length > 0
      ? fills.filter((f) => f.side === 'sell').length / fills.length
      : 0;

    return {
      balance: wallet?.balancePusd ?? 0,
      available: wallet?.availableBalance ?? 0,
      marginUsed: wallet?.marginUsed ?? 0,
      unrealizedPnl: totalPnl,
      totalFees,
      openPositions: positions.length,
      totalTrades: fills.length,
      winRate,
    };
  }
}

export { DEFAULT_SETTINGS };
