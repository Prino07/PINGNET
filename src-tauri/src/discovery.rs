use crossbeam_channel::{unbounded, Receiver, Sender};
use network_interface::NetworkInterfaceConfig;
use serde::{Deserialize, Serialize};
use socket2::{Domain, Protocol, Socket, Type};
use std::collections::HashMap;
use std::net::{IpAddr, Ipv4Addr, SocketAddr, UdpSocket};
use std::sync::{Arc, Mutex, OnceLock, RwLock};
use std::thread;
use std::time::{Duration, Instant};

const DISCOVERY_PORT: u16 = 15353;
const PEER_TIMEOUT_SECS: u64 = 15;
const ANNOUNCE_INTERVAL_SECS: u64 = 3;

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct PeerInfo {
    pub device_id: String,
    pub username: String,
    pub ip_address: String,
    pub port: u16,
    pub public_key: String,
    pub is_online: bool,
}

#[derive(Clone, Debug)]
struct Peer {
    device_id: String,
    username: String,
    ip_address: String,
    port: u16,
    public_key: String,
    is_online: bool,
    discovered_in_process: bool,
    last_seen: Instant,
}

impl From<&Peer> for PeerInfo {
    fn from(peer: &Peer) -> Self {
        Self {
            device_id: peer.device_id.clone(),
            username: peer.username.clone(),
            ip_address: peer.ip_address.clone(),
            port: peer.port,
            public_key: peer.public_key.clone(),
            is_online: peer.is_online,
        }
    }
}

#[derive(Clone, Debug)]
pub enum DiscoveryEvent {
    PeerDiscovered { peer: PeerInfo },
    PeerUpdated { peer: PeerInfo },
    PeerLost { device_id: String },
}

#[derive(Serialize, Deserialize, Debug)]
enum MessageType {
    Hello,
    Bye,
}

#[derive(Serialize, Deserialize, Debug)]
struct DiscoveryPacket {
    msg_type: MessageType,
    peer: PeerInfo,
}

pub struct DiscoveryManager {
    peers: Arc<RwLock<HashMap<String, Peer>>>,
    running: Arc<Mutex<bool>>,
    local_device_id: Arc<RwLock<Option<String>>>,
    event_sender: Sender<DiscoveryEvent>,
    event_receiver: Receiver<DiscoveryEvent>,
}

#[derive(Clone)]
struct LocalDiscoveryEndpoint {
    peer: PeerInfo,
    peers: Arc<RwLock<HashMap<String, Peer>>>,
    event_sender: Sender<DiscoveryEvent>,
}

static LOCAL_DISCOVERY_REGISTRY: OnceLock<Mutex<HashMap<String, LocalDiscoveryEndpoint>>> =
    OnceLock::new();

impl DiscoveryManager {
    pub fn new() -> Self {
        let (sender, receiver) = unbounded();
        Self {
            peers: Arc::new(RwLock::new(HashMap::new())),
            running: Arc::new(Mutex::new(false)),
            local_device_id: Arc::new(RwLock::new(None)),
            event_sender: sender,
            event_receiver: receiver,
        }
    }

    pub fn start(
        &self,
        device_id: String,
        username: String,
        port: u16,
        public_key: String,
    ) -> Result<bool, String> {
        let mut running = self.running.lock().unwrap();
        if *running {
            return Ok(false);
        }

        *running = true;
        *self.local_device_id.write().unwrap() = Some(device_id.clone());
        let running_clone = self.running.clone();
        let peers = self.peers.clone();
        let event_sender = self.event_sender.clone();
        let local_device_id = device_id.clone();
        let local_device_id_for_in_process = device_id.clone();

        // Create UDP socket
        let socket = create_multicast_socket(DISCOVERY_PORT).map_err(|e| e.to_string())?;
        let socket_send = socket.try_clone().map_err(|e| e.to_string())?;

        // Prepare local peer info for announcement
        // We set IP to 0.0.0.0 initially, receiver will fill it in
        let local_peer_info = PeerInfo {
            device_id: device_id.clone(),
            username: username.clone(),
            ip_address: "0.0.0.0".to_string(),
            port,
            public_key: public_key.clone(),
            is_online: true,
        };
        let local_loopback_peer = PeerInfo {
            ip_address: Ipv4Addr::LOCALHOST.to_string(),
            ..local_peer_info.clone()
        };

        register_in_process_peer(
            &local_device_id_for_in_process,
            &local_loopback_peer,
            &peers,
            &event_sender,
        );

        println!("Starting UDP discovery on port {}", DISCOVERY_PORT);

        // Spawn listener thread
        let peers_listen = peers.clone();
        let running_listen = running_clone.clone();
        let event_sender_listen = event_sender.clone();

        thread::spawn(move || {
            let mut buf = [0u8; 4096];
            socket
                .set_read_timeout(Some(Duration::from_millis(500)))
                .ok();

            while *running_listen.lock().unwrap() {
                match socket.recv_from(&mut buf) {
                    Ok((amt, src_addr)) => {
                        if let Ok(packet) = serde_json::from_slice::<DiscoveryPacket>(&buf[..amt]) {
                            // Ignore own packets
                            if packet.peer.device_id == local_device_id {
                                continue;
                            }

                            match packet.msg_type {
                                MessageType::Hello => {
                                    let peer_info = PeerInfo {
                                        ip_address: src_addr.ip().to_string(),
                                        ..packet.peer
                                    };
                                    upsert_discovered_peer(
                                        &peers_listen,
                                        &event_sender_listen,
                                        &peer_info,
                                        false,
                                    );
                                }
                                MessageType::Bye => {
                                    let mut peers_lock = peers_listen.write().unwrap();
                                    if let Some(peer) = peers_lock.get_mut(&packet.peer.device_id) {
                                        peer.is_online = false;
                                        let _ =
                                            event_sender_listen.send(DiscoveryEvent::PeerLost {
                                                device_id: packet.peer.device_id.clone(),
                                            });
                                    }
                                }
                            }
                        }
                    }
                    Err(_) => {
                        // Timeout or error, just continue
                    }
                }
            }
        });

        // Spawn announcer thread
        thread::spawn(move || {
            let broadcast_addr = SocketAddr::new(IpAddr::V4(Ipv4Addr::BROADCAST), DISCOVERY_PORT);

            // Also try common subnet broadcast addresses for better LAN coverage
            let extra_broadcasts: Vec<SocketAddr> = get_local_broadcast_addresses()
                .into_iter()
                .map(|ip| SocketAddr::new(IpAddr::V4(ip), DISCOVERY_PORT))
                .collect();

            println!(
                "[Pingo Discovery] Announcer started. Broadcast targets: {:?} + {:?}",
                broadcast_addr, extra_broadcasts
            );

            while *running_clone.lock().unwrap() {
                // Same-process discovery keeps local simulations and tests reliable on platforms
                // where UDP broadcast to multiple sockets on the same machine is inconsistent.
                sync_in_process_peers(
                    &local_device_id_for_in_process,
                    &local_loopback_peer,
                    &peers,
                    &event_sender,
                );

                let packet = DiscoveryPacket {
                    msg_type: MessageType::Hello,
                    peer: local_peer_info.clone(),
                };

                if let Ok(data) = serde_json::to_vec(&packet) {
                    // Send to global broadcast
                    let _ = socket_send.send_to(&data, broadcast_addr);
                    // Send to all subnet-specific broadcast addresses
                    for addr in &extra_broadcasts {
                        let _ = socket_send.send_to(&data, addr);
                    }
                }

                // Check for stale peers
                {
                    let mut peers_lock = peers.write().unwrap();
                    let now = Instant::now();
                    let timeout = Duration::from_secs(PEER_TIMEOUT_SECS);

                    for (id, peer) in peers_lock.iter_mut() {
                        if peer.is_online && now.duration_since(peer.last_seen) > timeout {
                            peer.is_online = false;
                            let _ = event_sender.send(DiscoveryEvent::PeerLost {
                                device_id: id.clone(),
                            });
                        }
                    }
                }

                thread::sleep(Duration::from_secs(ANNOUNCE_INTERVAL_SECS));
            }

            // Send Bye
            unregister_in_process_peer(&local_device_id_for_in_process);
            let packet = DiscoveryPacket {
                msg_type: MessageType::Bye,
                peer: local_peer_info,
            };
            if let Ok(data) = serde_json::to_vec(&packet) {
                let _ = socket_send.send_to(&data, broadcast_addr);
            }
        });

        Ok(true)
    }

    pub fn stop(&self) {
        let mut running = self.running.lock().unwrap();
        *running = false;
        if let Some(device_id) = self.local_device_id.write().unwrap().take() {
            unregister_in_process_peer(&device_id);
        }
    }

    pub fn get_peers(&self) -> Vec<PeerInfo> {
        self.peers
            .read()
            .unwrap()
            .values()
            .map(|p| p.into())
            .collect()
    }

    pub fn get_online_peers(&self) -> Vec<PeerInfo> {
        self.peers
            .read()
            .unwrap()
            .values()
            .filter(|p| p.is_online)
            .map(|p| p.into())
            .collect()
    }

    #[allow(dead_code)]
    pub fn get_peer(&self, device_id: &str) -> Option<PeerInfo> {
        self.peers.read().unwrap().get(device_id).map(|p| p.into())
    }

    #[allow(dead_code)]
    pub fn get_event_receiver(&self) -> Receiver<DiscoveryEvent> {
        self.event_receiver.clone()
    }

    #[allow(dead_code)]
    pub fn is_running(&self) -> bool {
        *self.running.lock().unwrap()
    }
}

impl Default for DiscoveryManager {
    fn default() -> Self {
        Self::new()
    }
}

fn create_multicast_socket(port: u16) -> std::io::Result<UdpSocket> {
    let socket = Socket::new(Domain::IPV4, Type::DGRAM, Some(Protocol::UDP))?;

    // Allow reusing the address so multiple instances can run on the same machine
    socket.set_reuse_address(true)?;
    #[cfg(not(windows))]
    socket.set_reuse_port(true)?; // Only on Unix-like

    socket.set_broadcast(true)?;

    let addr = SocketAddr::new(IpAddr::V4(Ipv4Addr::UNSPECIFIED), port);
    socket.bind(&addr.into())?;

    Ok(socket.into())
}

fn local_discovery_registry() -> &'static Mutex<HashMap<String, LocalDiscoveryEndpoint>> {
    LOCAL_DISCOVERY_REGISTRY.get_or_init(|| Mutex::new(HashMap::new()))
}

fn unregister_in_process_peer(device_id: &str) {
    if let Ok(mut peers) = local_discovery_registry().lock() {
        peers.remove(device_id);
    }
}

fn sync_in_process_peers(
    local_device_id: &str,
    local_peer: &PeerInfo,
    peers: &Arc<RwLock<HashMap<String, Peer>>>,
    event_sender: &Sender<DiscoveryEvent>,
) {
    let registry_snapshot = {
        let mut registry = local_discovery_registry().lock().unwrap();
        if let Some(endpoint) = registry.get_mut(local_device_id) {
            endpoint.peer = local_peer.clone();
        } else {
            registry.insert(
                local_device_id.to_string(),
                LocalDiscoveryEndpoint {
                    peer: local_peer.clone(),
                    peers: peers.clone(),
                    event_sender: event_sender.clone(),
                },
            );
        }
        registry
            .values()
            .map(|endpoint| endpoint.peer.clone())
            .collect::<Vec<_>>()
    };

    for peer_info in registry_snapshot {
        if peer_info.device_id == local_device_id {
            continue;
        }
        upsert_discovered_peer(peers, event_sender, &peer_info, true);
    }
}

fn register_in_process_peer(
    local_device_id: &str,
    local_peer: &PeerInfo,
    peers: &Arc<RwLock<HashMap<String, Peer>>>,
    event_sender: &Sender<DiscoveryEvent>,
) {
    let endpoints = {
        let mut registry = local_discovery_registry().lock().unwrap();
        registry.insert(
            local_device_id.to_string(),
            LocalDiscoveryEndpoint {
                peer: local_peer.clone(),
                peers: peers.clone(),
                event_sender: event_sender.clone(),
            },
        );
        registry.values().cloned().collect::<Vec<_>>()
    };

    for endpoint in endpoints {
        if endpoint.peer.device_id == local_device_id {
            continue;
        }
        upsert_discovered_peer(peers, event_sender, &endpoint.peer, true);
        upsert_discovered_peer(&endpoint.peers, &endpoint.event_sender, local_peer, true);
    }
}

fn upsert_discovered_peer(
    peers: &Arc<RwLock<HashMap<String, Peer>>>,
    event_sender: &Sender<DiscoveryEvent>,
    peer_info: &PeerInfo,
    discovered_in_process: bool,
) {
    let now = Instant::now();
    let mut peers_lock = peers.write().unwrap();
    let mut is_new = false;
    let peer = peers_lock
        .entry(peer_info.device_id.clone())
        .or_insert_with(|| {
            is_new = true;
            Peer {
                device_id: peer_info.device_id.clone(),
                username: peer_info.username.clone(),
                ip_address: peer_info.ip_address.clone(),
                port: peer_info.port,
                public_key: peer_info.public_key.clone(),
                is_online: true,
                discovered_in_process,
                last_seen: now,
            }
        });

    let changed = is_new
        || peer.username != peer_info.username
        || peer.ip_address != peer_info.ip_address
        || peer.port != peer_info.port
        || peer.public_key != peer_info.public_key
        || !peer.is_online
        || peer.discovered_in_process != discovered_in_process;

    peer.username = peer_info.username.clone();
    peer.ip_address = peer_info.ip_address.clone();
    peer.port = peer_info.port;
    peer.public_key = peer_info.public_key.clone();
    peer.is_online = true;
    peer.discovered_in_process = discovered_in_process;
    peer.last_seen = now;

    if changed {
        let event = if is_new {
            DiscoveryEvent::PeerDiscovered {
                peer: (&*peer).into(),
            }
        } else {
            DiscoveryEvent::PeerUpdated {
                peer: (&*peer).into(),
            }
        };
        let _ = event_sender.send(event);
    }
}

/// Get broadcast addresses for all local network interfaces
/// Uses network_interface crate for accurate enumeration of ALL NICs
fn get_local_broadcast_addresses() -> Vec<Ipv4Addr> {
    let mut addresses = Vec::new();

    // Use the network_interface crate for proper enumeration
    if let Ok(interfaces) = network_interface::NetworkInterface::show() {
        for iface in &interfaces {
            for addr in &iface.addr {
                if let network_interface::Addr::V4(v4) = addr {
                    let ip = v4.ip;
                    if ip.is_loopback() {
                        continue;
                    }
                    // If the interface provides a broadcast address, use it
                    if let Some(bcast) = v4.broadcast {
                        if !addresses.contains(&bcast) && bcast != Ipv4Addr::BROADCAST {
                            addresses.push(bcast);
                        }
                    } else {
                        // Fallback: compute /24 broadcast
                        let octets = ip.octets();
                        if let Some(netmask) = v4.netmask {
                            let mask = netmask.octets();
                            let bcast = Ipv4Addr::new(
                                octets[0] | !mask[0],
                                octets[1] | !mask[1],
                                octets[2] | !mask[2],
                                octets[3] | !mask[3],
                            );
                            if !addresses.contains(&bcast) && bcast != Ipv4Addr::BROADCAST {
                                addresses.push(bcast);
                            }
                        } else {
                            let bcast = Ipv4Addr::new(octets[0], octets[1], octets[2], 255);
                            if !addresses.contains(&bcast) && bcast != Ipv4Addr::BROADCAST {
                                addresses.push(bcast);
                            }
                        }
                    }
                }
            }
        }
    }

    // Fallback: use the connect() trick if no interfaces found
    if addresses.is_empty() {
        if let Ok(addrs) = local_ip_addresses() {
            for ip in addrs {
                let octets = ip.octets();
                let broadcast = Ipv4Addr::new(octets[0], octets[1], octets[2], 255);
                if !addresses.contains(&broadcast) && broadcast != Ipv4Addr::BROADCAST {
                    addresses.push(broadcast);
                }
            }
        }
    }

    addresses
}

/// Get all local IPv4 addresses (non-loopback)
fn local_ip_addresses() -> Result<Vec<Ipv4Addr>, String> {
    let socket = UdpSocket::bind("0.0.0.0:0").map_err(|e| e.to_string())?;

    // Try to find local IPs by connecting to a well-known address
    // This doesn't actually send packets, just determines the route
    let mut ips = Vec::new();

    for target in &[
        "8.8.8.8:80",
        "192.168.1.1:80",
        "10.0.0.1:80",
        "172.16.0.1:80",
    ] {
        if let Ok(()) = socket.connect(*target) {
            if let Ok(local_addr) = socket.local_addr() {
                if let IpAddr::V4(ip) = local_addr.ip() {
                    if !ip.is_loopback() && !ips.contains(&ip) {
                        ips.push(ip);
                    }
                }
            }
        }
    }

    Ok(ips)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::thread;
    use std::time::Duration;

    #[test]
    fn test_local_discovery() {
        let dm1 = DiscoveryManager::new();
        let dm2 = DiscoveryManager::new();

        let id1 = "device1".to_string();
        let id2 = "device2".to_string();

        let pk1 = "pubkey1".to_string();
        let pk2 = "pubkey2".to_string();

        dm1.start(id1.clone(), "User1".to_string(), 1234, pk1.clone())
            .unwrap();
        dm2.start(id2.clone(), "User2".to_string(), 5678, pk2.clone())
            .unwrap();

        // Wait for discovery
        thread::sleep(Duration::from_secs(4));

        // Check if DM1 found DM2
        let peers1 = dm1.get_peers();
        println!("DM1 peers: {:?}", peers1);
        let found_dm2 = peers1.iter().any(|p| p.device_id == id2);

        // Check if DM2 found DM1
        let peers2 = dm2.get_peers();
        println!("DM2 peers: {:?}", peers2);
        let found_dm1 = peers2.iter().any(|p| p.device_id == id1);

        dm1.stop();
        dm2.stop();

        assert!(found_dm2, "DM1 should have found DM2");
        assert!(found_dm1, "DM2 should have found DM1");
    }
}
