import { AdminUserRecord, AuthUser, Order, OrderStatus, ProductListing } from '../types/catalog';

const TOKEN_STORAGE_KEY = 'catalog_genius_token';

export function getStoredToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string | null) {
  try {
    if (token) {
      localStorage.setItem(TOKEN_STORAGE_KEY, token);
    } else {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(path, {
    ...options,
    credentials: 'include',
    headers,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 404 && !data.error) {
      throw new Error('API route not found (404). Please refresh the page and ensure the backend server is running.');
    }
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export const api = {
  async session(): Promise<{ user: AuthUser | null; hasAdmin: boolean; storageMode?: string }> {
    return request<{ user: AuthUser | null; hasAdmin: boolean; storageMode?: string }>(
      '/api/auth/session'
    );
  },

  async authStatus(): Promise<{ hasAdmin: boolean; storageMode?: string }> {
    return request<{ hasAdmin: boolean; storageMode?: string }>('/api/auth/status');
  },

  async setupAdmin(
    username: string,
    password: string,
    displayName: string
  ): Promise<{ user: AuthUser; token: string }> {
    const res = await request<{ user: AuthUser; token: string }>('/api/auth/setup-admin', {
      method: 'POST',
      body: JSON.stringify({ username, password, displayName }),
    });
    setStoredToken(res.token);
    return res;
  },

  async login(username: string, password: string): Promise<{ user: AuthUser; token: string }> {
    const res = await request<{ user: AuthUser; token: string }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    });
    setStoredToken(res.token);
    return res;
  },

  async register(
    username: string,
    password: string,
    displayName: string
  ): Promise<{ user: AuthUser; token: string }> {
    const res = await request<{ user: AuthUser; token: string }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ username, password, displayName }),
    });
    setStoredToken(res.token);
    return res;
  },

  async logout(): Promise<void> {
    try {
      await request('/api/auth/logout', { method: 'POST' });
    } finally {
      setStoredToken(null);
    }
  },

  async me(): Promise<AuthUser> {
    const res = await request<{ user: AuthUser }>('/api/auth/me');
    return res.user;
  },

  async listProducts(): Promise<ProductListing[]> {
    const res = await request<{ products: ProductListing[] }>('/api/products');
    return res.products;
  },

  async createProduct(product: ProductListing): Promise<ProductListing> {
    const res = await request<{ product: ProductListing }>('/api/products', {
      method: 'POST',
      body: JSON.stringify(product),
    });
    return res.product;
  },

  async updateProduct(id: string, patch: Partial<ProductListing>): Promise<ProductListing> {
    const res = await request<{ product: ProductListing }>(`/api/products/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(patch),
    });
    return res.product;
  },

  async deleteProduct(id: string): Promise<void> {
    await request(`/api/products/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  async listOrders(): Promise<Order[]> {
    const res = await request<{ orders: Order[] }>('/api/orders');
    return res.orders;
  },

  async placeOrder(payload: {
    items: Array<{ productId: string; quantity: number }>;
    shippingName: string;
    shippingAddress: string;
  }): Promise<Order> {
    const res = await request<{ order: Order }>('/api/orders', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return res.order;
  },

  async updateOrderStatus(orderId: string, status: OrderStatus): Promise<Order> {
    const res = await request<{ order: Order }>(`/api/orders/${encodeURIComponent(orderId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    return res.order;
  },

  async listUsers(): Promise<AdminUserRecord[]> {
    const res = await request<{ users: AdminUserRecord[] }>('/api/users');
    return res.users;
  },

  async updateUserRole(userId: number, role: 'admin' | 'user'): Promise<AdminUserRecord> {
    const res = await request<{ user: AdminUserRecord }>(`/api/users/${userId}/role`, {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    });
    return res.user;
  },

  async deleteUser(userId: number): Promise<void> {
    await request(`/api/users/${userId}`, { method: 'DELETE' });
  },
};

export function formatCents(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}
