import * as SecureStore from 'expo-secure-store';

const ACCESS_TOKEN_KEY = 'opsdeck.access-token';
const REFRESH_TOKEN_KEY = 'opsdeck.refresh-token';

export type AuthTokens = {
  accessToken: string;
  refreshToken: string;
};

export const getAccessToken = () => SecureStore.getItemAsync(ACCESS_TOKEN_KEY);
export const getRefreshToken = () => SecureStore.getItemAsync(REFRESH_TOKEN_KEY);

export const storeAuthTokens = async ({ accessToken, refreshToken }: AuthTokens) => {
  await SecureStore.setItemAsync(ACCESS_TOKEN_KEY, accessToken);
  await SecureStore.setItemAsync(REFRESH_TOKEN_KEY, refreshToken);
};

export const clearAuthTokens = async () => {
  await Promise.all([
    SecureStore.deleteItemAsync(ACCESS_TOKEN_KEY),
    SecureStore.deleteItemAsync(REFRESH_TOKEN_KEY),
  ]);
};
