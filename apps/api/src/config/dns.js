import dns from 'node:dns';

export const configureDnsResolvers = () => {
  dns.setServers(['8.8.8.8', '1.1.1.1']);
};
