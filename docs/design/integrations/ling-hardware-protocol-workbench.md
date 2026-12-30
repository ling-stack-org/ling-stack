# Ling Hardware Protocol Workbench

Status: approved design and research baseline
Owner: Ling platform maintainers
Last verified: 2026-12-02 (connection/protocol coverage, Mobile Modbus TCP/BLE source slices, and offline capture evidence)
Document type: hardware diagnostics, protocol development, and adapter acceptance

Related designs:
[Device Support Platform](ling-device-support-platform.md) ·
[Runtime Contract](ling-device-support-platform-runtime-contract.md) ·
[Device Developer Execution and Connectivity](ling-device-developer-execution.md) ·
[D13 delivery and evidence](plans/ling-device-support-platform-implementation-plan.md#d13-hardware-protocol-development-and-debugging)

## 1. Product workflow

A developer uses Ling to connect a bench device, inspect its communications, identify
the failing layer, and retest a protocol or device profile. A verified profile and
protocol implementation can then ship through the existing device adapter registry.
Standard sessions use the registered capabilities, such as reading a sensor value or
applying a documented device setting with verification.

Keep a protocol implementation reusable across models. The RS-485 transceiver and
UART settings establish a serial link; a TCP socket establishes a network link.
Modbus RTU and Modbus TCP define different framing for the same application protocol.
The manufacturer's register map identifies the values, units, and supported
operations for a particular device and firmware. Keep the transport, codec, and
vendor profile independently versioned.
[Modbus Organization specifications](https://www.modbus.org/modbus-specifications)

## 2. Open-source references

The roles below come from the linked upstream documentation. Dependency selection
requires build and behavior checks on Ling's target runtimes and the repository's
dependency and license review. Each accepted adapter records its actual library,
driver, and firmware versions.

| Area | Project | Use in Ling | Upstream source |
| --- | --- | --- | --- |
| PC serial transport | Node SerialPort | Candidate for a daemon-side serial transport on Windows, macOS, and Linux. | [README and license](https://github.com/serialport/node-serialport) |
| Android USB serial | usb-serial-for-android | Candidate for the Android native module using USB Host and a supported USB-to-serial or USB-to-RS-485 adapter. The library exposes a serial stream for the protocol layer. | [Driver library](https://github.com/mik3y/usb-serial-for-android) · [Android USB Host](https://developer.android.com/develop/connectivity/usb/host) |
| Mobile BLE | react-native-ble-plx | Candidate for GATT discovery, reads, writes, and notifications. Verify native build compatibility with Ling's Expo and React Native versions and exercise the supported accessory on physical phones. | [Library and compatibility](https://github.com/dotintent/react-native-ble-plx#compatibility) · [Core Bluetooth](https://developer.apple.com/documentation/corebluetooth) |
| Modbus | PyModbus and libmodbus | Use a PyModbus TCP server as an independent simulator and PyModbus clients as a bench reference. libmodbus is a C implementation for serial and Ethernet on its supported hosts, under LGPL v2.1 or later. | [PyModbus](https://github.com/pymodbus-dev/pymodbus) · [libmodbus](https://github.com/stephane/libmodbus) |
| BACnet | BACnet Stack and BACpypes3 | Inspect the BACnet/IP, MS/TP, and BACnet/SC bindings in the C stack. Use the Python library for an independent PC test peer and its MCP interface as a reference for typed object and property tools. | [BACnet standard](https://bacnet.org/about-bacnet-standard/) · [BACnet Stack](https://github.com/bacnet-stack/bacnet-stack) · [BACpypes3](https://github.com/JoelBender/BACpypes3#mcp-model-context-protocol-integration) |
| MQTT | Eclipse Mosquitto and MQTT.js | Use a bench broker and a reference client to test subscriptions, retained messages, reconnect, and mapped device state. | [MQTT 5.0](https://docs.oasis-open.org/mqtt/mqtt/v5.0/os/mqtt-v5.0-os.html) · [Mosquitto](https://github.com/eclipse-mosquitto/mosquitto) · [MQTT.js](https://github.com/mqttjs/MQTT.js) |
| CoAP | libcoap and aiocoap | Use an independent client and server to test resource reads, writes, and observation. | [CoAP RFC 7252](https://www.rfc-editor.org/rfc/rfc7252.html) · [CoAP Observe](https://www.rfc-editor.org/rfc/rfc7641.html) · [libcoap](https://github.com/obgm/libcoap) · [aiocoap](https://github.com/chrysn/aiocoap) |
| Capture and decode | Wireshark and sigrok | Use Wireshark capture files and the packet/detail view as references for network traces. Use sigrok's acquisition and decoder split as a reference for logic analyzer traces and timing analysis. | [Wireshark capture formats](https://www.wireshark.org/docs/wsug_html_chunked/_files_and_folders.html) · [libsigrokdecode](https://github.com/sigrokproject/libsigrokdecode) |
| Workbench UI | Serial Studio | Reference for serial console, dashboard, and channel mapping. The GPL build covers serial, BLE, and network sockets. Upstream documents Modbus and CAN among the Pro features. | [Free and Pro features](https://github.com/Serial-Studio/Serial-Studio#free-or-pro) · [Licensing](https://github.com/Serial-Studio/Serial-Studio/blob/master/LICENSE.md) |
| CAN traces | SocketCAN with can-utils and cantools | On a supported Linux host or bridge, use SocketCAN tooling as a reference for recording bench traffic. cantools reads DBC and can decode captured signals from a provided, matching database. | [can-utils](https://github.com/linux-can/can-utils) · [cantools](https://github.com/cantools/cantools) |
| Binary format definitions | Kaitai Struct | Reference for describing a documented binary layout and generating and testing a parser. Connection state, access, timeouts, and device operations remain part of the adapter contract. | [Kaitai Struct](https://github.com/kaitai-io/kaitai_struct) |
| Embedded and industrial integration | ESPHome and Apache PLC4X | ESPHome illustrates a local controller for known Modbus registers. PLC4X illustrates a unified driver interface across industrial PLC protocols and is a candidate for a separately evaluated industrial integration. | [ESPHome Modbus Controller](https://esphome.io/components/modbus_controller/) · [Apache PLC4X](https://github.com/apache/plc4x) |

## 3. Architecture

```mermaid
flowchart TB
  Developer["Developer session and protocol workbench"]
  Standard["Standard device session"]
  Adapter["Registered device adapter and capability broker"]
  Session["Protocol session on the owning host"]
  Codec["Protocol codec and versioned device profile"]
  Transport["Native USB, BLE or LAN transport, or a local bridge"]
  Device["Selected hardware"]
  Capture["Local capture journal and trace artifacts"]
  Replay["Offline decoder replay and device simulator"]

  Developer --> Session
  Standard --> Adapter --> Session
  Session <--> Codec
  Session <--> Transport <--> Device
  Transport -->|"Observed I/O and timestamps"| Capture
  Capture --> Replay
  Replay --> Codec
  Capture --> Developer
  Replay --> Developer
```

| Component | Contract |
| --- | --- |
| Transport and bridge | Enumerate supported interfaces, open a device connection, and report actual connection settings and errors. Own link timing, receive buffers, and per-bus coordination where required. A bridge reports its hardware channel and firmware and provides acquisition timestamps when available. |
| Protocol codec | Frame, parse, and validate the declared protocol. Keep codecs deterministic and reuse them across hosts where the runtime permits. Use the same recorded frames and expected results on PC, Android, and iOS. |
| Device profile | Declare model and firmware scope, matching device identity and connection parameters, register or GATT field definitions, units, scaling, and capability mappings. Keep the source specification and profile version with the adapter. Treat profile imports as validated data. |
| Capture and replay | Store observed traffic and results with source and timing metadata. Replay capture data into an offline decoder or use a simulator as the attached test target. |
| Workbench and adapter registry | Show the link, request/response trace, decoded values, and diagnosis in developer sessions. Record the validated profile, fixtures, and field acceptance when publishing the adapter for standard use. |

The device task owner keeps the connection, capabilities, journal, and verification
authority. The developer workbench uses the owner's native tools and can start
supported typed diagnostics through the broker. The model receives bounded evidence,
can compare decoded fields with the device's documentation, and can help produce
parser changes and regression fixtures. The operator's native workbench actions and
the broker's typed actions follow the existing execution and verification contracts.
[Device Developer Execution](ling-device-developer-execution.md#11-developer-workflow-and-native-tools)

### Daemon Modbus TCP runtime boundary

The Daemon stores each operator-registered target in a SQLite catalog. Its profile
binds the host, port, Unit ID and connection revision. Changing the profile requires
the current revision and a new revision. Retired revisions stay fenced after
restart. Every request uses the registered Unit ID. A conflicting Unit ID fails
before a request frame is sent.

| Method and path | Contract |
| --- | --- |
| `GET /device-support/modbus-tcp/targets` | List active registered target profiles. |
| `POST /device-support/modbus-tcp/targets` | Register a target ID and profile. An identical registration is idempotent. |
| `PUT /device-support/modbus-tcp/targets/:targetId` | Replace the profile using its expected connection revision. |
| `DELETE /device-support/modbus-tcp/targets/:targetId` | Revoke the target using its expected connection revision. |
| `POST /device-support/modbus-tcp/targets/:targetId/diagnose` | Run one bounded request and return the response and frame capture. |
| `POST /device-support/modbus-tcp/targets/:targetId/register-operation` | Run a typed register read or write. The response includes the measured values and verification outcome. |
| `GET /device-support/modbus-tcp/captures/:captureId` | Read a local capture, including its endpoint and recorded frame bytes. |
| `POST /device-support/modbus-tcp/captures/:captureId/replay` | Decode the stored frames offline. |
| `POST /device-support/modbus-tcp/targets/:targetId/read-tasks` | Prepare a durable, PC-owned holding-register or input-register read. |
| `GET /device-support/modbus-tcp/targets/:targetId/read-tasks/:taskId` | Retrieve the task, local measurements and any current approval reference. |

A typed write sends the write once, then issues a fresh FC03 read of the same
register range. The returned values are the measured readback. A mismatch leaves
`verified` false. A target change or transport failure retains the accumulated frames
under the same capture ID. Mobile uses its native socket through its own task journal.
Local emulator and Simulator evidence is tracked in the [implementation
plan](plans/ling-device-support-platform-implementation-plan.md).

The control-plane routes use the Daemon's local-origin or bearer checks. To schedule
a read, provide a new `requestId`, the selected target's `expectedConnectionRevision`,
a `capabilityId` of `modbus.read_holding_registers` or `modbus.read_input_registers`,
and the zero-based `address`. The optional `quantity` defaults to one. The Daemon
looks up the endpoint from the catalog and assigns the task to its Gateway workspace.
The caller follows the `task.taskId` in the response. Repeating the same request
returns the original task. Reusing its request ID with changed parameters fails.

The default `approval` of `local` records the operator's authorization and queues
the read for the local worker. Setting it to `paired` assigns the decision to the
currently paired phone. A supporting phone requests `device.register-read-review.v1`
in its authentication challenge. Both signatures cover the negotiated features.
With device read and approval permissions, `device.reads.review` returns up to 64
reads assigned to that phone's pairing epoch and workspace binding. The review
includes the target label, Unit ID, function code, register range, expiry and sharing
choice. The phone can approve the exact pending action or revoke it. Local reads
retain the values in SQLite. The paired projection includes measured values only
when the operator explicitly sets `shareReading` to true. A reconnect or task-status
query reads the journal without sending another register request.

The Daemon upgrades earlier register journals in one SQLite transaction. It
restores the Unit ID from the original request and the expiry from its matching
capability snapshot. Historical measurements remain available locally. A prepared
read whose journal lacks the original endpoint fingerprint, expiry, or required
phone binding is cancelled during upgrade. The operator can submit a new read
against the current target.

The BACnet/IP and CoAP UDP workbench uses the same target binding and capture boundary:

| Method and path | Contract |
| --- | --- |
| `GET /device-support/hardware-udp/targets` | List active BACnet/IP and CoAP target bindings. |
| `POST /device-support/hardware-udp/targets` | Register a target with a protocol-specific UDP profile. |
| `PUT /device-support/hardware-udp/targets/:targetId` | Replace a target profile using its expected connection revision. The protocol binding is stable for the target. |
| `DELETE /device-support/hardware-udp/targets/:targetId` | Revoke a target using its expected connection revision. |
| `POST /device-support/hardware-udp/targets/:targetId/bacnet-read-property` | Execute one typed BACnet/IP `ReadProperty` request and return its decoded match and capture. |
| `POST /device-support/hardware-udp/targets/:targetId/coap-request` | Execute one bounded CoAP resource request and return its decoded response and capture. |
| `GET /device-support/hardware-udp/captures/:captureId` | Read the recorded datagrams and the protocol, codec version and connection profile used for the exchange. |
| `POST /device-support/hardware-udp/captures/:captureId/replay` | Decode the stored exchange offline. The response contains the replay capture and an `analysis` with decoded frames and their request/response match. |

A live UDP exchange records the outgoing request attempt and each received
datagram before matching. The capture retains malformed replies and replies with
a different request identity. An interrupted exchange returns its capture ID,
including when the connection failed before a frame was available.

Offline replay checks frame digests and uses the recorded codec and profile
revisions. It can inspect a capture after a target has changed or been revoked.
A missing reply yields `incomplete_capture`. A malformed reply yields
`invalid_frame`. Legacy captures without a UDP binding return
`binding_unavailable`, and unsupported codec revisions return `codec_unavailable`.
A damaged stored digest returns HTTP 422. BACnet/IP and CoAP exchange and replay
have local loopback coverage. Physical devices require separate acceptance.

### 3.1 Capture provenance and offline replay

- Record target and protocol profile revision, interface or bus channel, active
  connection settings, capture source, direction, sequence, bytes or typed fields,
  timestamps, and errors. Mark the capture as host I/O, instrument observation, or
  simulated data. A serial driver can return partial or combined chunks and an OS
  receipt time. A physical capture can show wire-level timing with its own resolution.
- Track dropped samples, capture truncation, reconnect boundaries, and timestamp
  precision. Retain the reference from every decoded field to its capture event.
  High-rate collection and buffering run near the device. The model or paired PC
  consumes summaries and selected, authorized excerpts.
- Record the decoder and profile revisions alongside each replay. Check expected
  outputs for normal responses, malformed or partial input, error responses, timeouts,
  and reconnects. Results from simulators, imported captures, and live observations
  are labeled with their provenance. Support PCAP/PCAPNG import for applicable network
  traffic and selected native capture formats as adapter-specific work.
- Keep approved changes bound to the target, session revision, and action. Verify the
  new device state on the owning host after a live change. An interrupted write
  follows the runtime contract's observation and reconciliation rules.
  [Approval and recovery contract](ling-device-support-platform-runtime-contract.md#3-approval-and-dispatch)

### 3.2 Standalone Mobile and PC collaboration

| Placement | Device connection and capture | Workbench and verification |
| --- | --- | --- |
| Android phone alone | Supported USB Host and a data-capable cable to a verified USB-to-serial or RS-485 adapter, or a supported BLE/LAN device or bridge. | The phone owns the session, can capture and decode locally, and runs supported diagnosis and verification. |
| iPhone alone | Use an authorized BLE or LAN interface, including a local hardware bridge for a wired bus. Validate a vendor-supported wired accessory as its own path. | The phone owns the task and can use local evidence and playbooks. The bridge runs the link-specific acquisition and timing. |
| PC alone | A supported native serial, network, BLE, or instrument interface. | The daemon owns the task, runs the adapter, and hosts the developer workspace. |
| Remote PC assists Mobile | The phone keeps the selected direct link or local bridge. | PC can analyze selected traces and validate profile or parser changes. The phone verifies compatible artifact versions and applies the supported next step against its target. |

The bridge can be a local embedded device or a supported small Linux host. Design a
bridge control interface that reports its hardware port, supported framing and capture
features, and availability before dispatch. When accurate wire timing matters, sample
at the bridge or a logic analyzer. The PC link carries authorized evidence and
proposals through the existing collaboration route. A USB-C accessory path requires
evidence for the actual phone, interface, cable, power, and native API combination.
[PC-assisted execution](ling-device-developer-execution.md#22-pc-assisted-phone-execution) ·
[Android USB Host](https://developer.android.com/develop/connectivity/usb/host) ·
[Apple USB-C accessory support](https://support.apple.com/en-us/105099) ·
[Apple External Accessory](https://developer.apple.com/documentation/externalaccessory)

### 3.3 Modbus TCP over a local network

A phone on site Wi-Fi connects directly to a reachable Modbus TCP server, including a
device wired to the same network. The device uses its existing Modbus service. For a
serial device behind a Modbus TCP to RTU gateway, the socket peer is the gateway and
the Unit Identifier selects the downstream station. A transparent RTU tunnel over
TCP still uses RTU framing and requires a separate transport and codec binding.

- **Target and route.** Select a device profile and enter or import the IP address
  or hostname, TCP port (default `502`), and the device's Unit Identifier. Bind
  the task's device, owning host, resolved peer address, port, unit, and profile
  revision to the connection. Match a device identifier where the device supports
  it; otherwise confirm the match with the operator or trusted site inventory. An
  address and Unit Identifier route a request but do not authenticate a device on
  classic Modbus TCP. Revalidate the target on reconnect or when the endpoint,
  network path, or profile changes.
- **Native socket and permissions.** Android and iOS open the socket in the Mobile
  adapter; PC opens it in the Daemon adapter. Respect iOS local network access and
  Android network permissions for the supported OS and target SDK. Report permission
  denial, no route, refused connection, response timeout, and Modbus exception
  separately. A hotspot or wired network adapter is usable when the owning host can
  actually route to the target. Standalone local playbooks use that route without PC
  pairing, Ling Server, or a model connection.
  [Apple local network privacy](https://developer.apple.com/documentation/technotes/tn3179-understanding-local-network-privacy) ·
  [Android local network permission](https://developer.android.com/privacy-and-security/local-network-permission)
- The native Mobile socket boundary carries an explicit response-framing mode. The
  Modbus adapter selects `modbus_tcp`, which completes on the MBAP length; a future
  request/response protocol can select the bounded `idle` mode. Protocol codecs stay
  above this transport boundary, so MQTT, CoAP, and vendor TCP framing do not inherit
  Modbus assumptions.
- **Codec and capture.** Add a `tcp` transport to the workbench capture and profile
  contracts and share a separate Modbus TCP codec across hosts. Reassemble the stream
  using the Modbus Application Protocol (MBAP) header length within the protocol
  frame limit. Validate protocol ID and match replies to the pending transaction,
  unit, and function on the current socket; handle Modbus exception replies
  separately. Capture ordered socket bytes with direction, actual endpoint, and
  connection revision. Retain incomplete frames and reconnect boundaries for replay;
  a phone trace describes the app's own socket traffic. RTU captures and profiles
  keep their existing framing and decoder.
  [Modbus TCP messaging guide](https://www.modbus.org/file/secure/messagingimplementationguide.pdf)
- **Profile and operations.** Share register and coil definitions, protocol offsets,
  data types, byte and word order, scaling, units, and capability mappings across RTU
  and TCP where the vendor documents the same map. Scope each profile to its model
  and firmware. Standard sessions run registered diagnostics and verified settings;
  developers can inspect requests and replies, replay them offline, and exercise
  documented reads and writes through the selected target. The model receives typed
  observations and the workbench shares raw captures only as task evidence.
  [Modbus application protocol](https://www.modbus.org/file/secure/modbusprotocolspecification.pdf)
- **Write verification and recovery.** Apply the existing approval and dispatch
  contract. Record the requested change and verification condition before dispatch.
  The owner reads the declared state on the same target after an acknowledged write.
  If the connection drops after dispatch and the effect is unknown, retain the
  attempt, revalidate the target, and read back before any further write. A successful
  socket exchange or write acknowledgment alone does not verify the device state.
  [Runtime interruptions](ling-device-support-platform-runtime-contract.md#41-interruptions)

## 4. Reference device and acceptance

Use a documented RS-485 Modbus RTU temperature or humidity module on the bench.
Record the vendor model and register-map revision, device firmware, adapter or bridge
hardware, and the host's OS and Ling build.

```mermaid
flowchart TD
  Spec["Import vendor register map and select transport"]
  Connect["Verify device identity and link settings"]
  Record["Read measurement and capture request and response"]
  Seek["Compare decoded value with the known bench measurement"]
  Replay["Replay good and failing traces against the codec or simulator"]
  Change["Verify a supported setting and read back on the live device"]
  Ship["Register versioned profile, adapter capabilities and fixtures"]
  Reuse["Read and verify the same measurement in a standard session"]
  Spec --> Connect --> Record --> Seek --> Replay --> Change --> Ship --> Reuse
```

- Verify one PC path, one Android USB path, and one iPhone path via a supported local
  bridge. Run the phone workflow with the PC unavailable. Exercise a paired PC
  assisting a phone-owned task and resume after the peer connection drops.
- Compare the measurement and its units with an independent reading or documented
  test value. Show an intentional link or decoder issue clearly in the trace. Replay the
  normal and failure captures and verify the expected results. Exercise one documented
  setting on the bench and verify it by reading back the same device.
- Track errors for a disconnected adapter, unavailable capability, stale profile,
  dropped capture data, and a changed target. Record the exact accepted host-device
  combinations. Use the same acceptance format for each added BLE, CAN, or vendor
  adapter, with the protocol and physical checks appropriate to its hardware.

The evidence ledger records the actual compatible devices, runtime versions, test
inputs, replay results, and physical acceptance for each combination.
[D13 delivery and evidence](plans/ling-device-support-platform-implementation-plan.md#d13-hardware-protocol-development-and-debugging)

### 4.1 Modbus TCP bench acceptance

Use a documented Ethernet device with a known reading and one reversible setting. A
Modbus TCP to RTU gateway gets its own acceptance record if supported.

| Path | Required evidence |
| --- | --- |
| Shared codec and simulator | The same fixtures produce the same decoded values on PC, Android, and iOS. Cover a split or combined socket read, invalid length, mismatched transaction or unit, exception reply, timeout, and loss or reconnect with a partial response. Replay saved captures offline. |
| PC, Android and iPhone on a physical network | Each host reaches the documented target. On both phones run independently of PC and Ling Server, including a local playbook with the model service unavailable. Compare a registered standard-session reading with a known value or bench reference and verify one documented setting with readback. |
| Phone interruption and resume | Deny local network access where the OS prompts, then test loss of Wi-Fi or app suspension. If a write may have reached the target, the resumed journal preserves the attempt and verifies the state after reconnect without sending the write again. A different target requires revalidation. |
| Remote PC assists a phone | The PC analyzes a shared capture and returns a proposal while the phone retains the socket and journal. Drop and restore the peer link and confirm that the PC receives the phone's verification result without changing the owner. |

Record physical and simulated runs separately. Retain host OS and Ling build, target
model and firmware, network topology, endpoint and unit, profile and codec revisions,
capture provenance, action attempt, and verification receipt for each accepted path.

## 5. Connection and protocol matrix

Use the connection and active interface to select a transport, the on-wire protocol
to select a driver, and the device profile to map documented fields and actions to
Ling capabilities. For example, USB-C through an RS-485 adapter uses the Modbus RTU
codec, while USB-C through an Ethernet adapter uses the same Modbus TCP codec as
Wi-Fi. Two models with the same Modbus TCP framing can use the same driver with
different register maps. This is the driver separation illustrated by PLC4X; device
capabilities, task state, and result verification are shared across Ling adapters.

### 5.1 Connection by execution host

Direct means the execution host opens the device connection itself. A local bridge
can supply a physical link for a phone-owned task, while an enrolled executor that
runs the device task owns its own journal. A remote PC can analyze receipts and
traces without taking over the connection. These are design paths; record support
for each app, operating system, and device combination after acceptance.

| Connection and interface | Android | iPhone | PC | Edge runtime |
| --- | --- | --- | --- | --- |
| USB serial to UART, RS-232, or RS-485 | USB Host on a supported phone, serial driver, and matching electrical adapter. | Documented accessory exposed to the app, or a local BLE/LAN bridge. | OS serial port or supported USB serial driver. | Native serial port or supported USB serial driver near the device. |
| USB ADB to Android or head unit | USB Host opens the selected ADB interface when the target grants debugging authorization. | Use an authorized network ADB path where supported, or let a reachable PC own USB ADB. A wired app path requires separate accessory evidence. | Platform ADB driver and target authorization. | A supported ADB backend and authorized target when the site needs local execution. |
| USB Ethernet or a device offering USB networking | Supported OS network adapter or peripheral interface; use the resulting IP route. | Supported USB-C Ethernet accessory; a device's USB networking mode needs its own compatibility check. | Supported OS network adapter or device network class and route. | Supported network adapter or device interface with a route to the target. |
| USB HID, such as a barcode reader or instrument | Use system input for keyboard mode or a documented interface when the app can access it. | Use focused app input or a supported vendor interface. | OS input or documented HID reports. | Supported HID interface for a documented local peripheral. |
| USB storage and artifact import | Import a user-selected file through the OS on a supported mounted volume. | Import a user-selected file through the OS on a supported mounted volume. | Import from an authorized mounted volume. | Import through the enrolled runtime's scoped artifact path. |
| Wi-Fi, Ethernet, or reachable hotspot | Use a verified local route; check that the hotspot permits communication with the selected peer. | Use a verified local route and satisfy local network permission. | Use the bound route on the host. | Use the enrolled runtime's route on the device network. |
| BLE GATT | Native GATT reads, writes, and notifications for the selected profile. | Native GATT reads, writes, and notifications for the selected profile. | Use a supported OS BLE backend. | Use a supported local BLE radio or bridge. |
| Bluetooth Classic serial (SPP/RFCOMM) | Use a supported pairing and RFCOMM service with OS permission. | Use a documented vendor accessory with an app-accessible interface, or a local bridge. Pairing alone does not make the serial service accessible to Ling. | Use a supported OS serial profile or vendor driver. | Use a supported local Bluetooth adapter and serial profile. |
| CAN or vehicle diagnostic interface | Use a documented USB, BLE, or LAN adapter that exposes the required channel and diagnostic capability. | Use a supported accessory or BLE/LAN bridge exposing the required channel. | Use a supported CAN interface or diagnostic adapter, such as SocketCAN on Linux. | Use a bus interface near the device; retain the acquisition channel, direction, and timing. |

For USB, record the host and peripheral data roles, cable and hub, power needs,
model, advertised USB class and interface, and the driver used. Validate serial driver
families such as CDC-ACM, FTDI, CP210x, and CH34x against the selected device. Identify
an exact interface and revalidate the target after detach or a change of route. A
device that is charging or visible to the OS may expose no data interface usable by
the app. Report unavailable data interface, permission denial, and lost link as
distinct states when the host can tell them apart. Keyboard input and file selection
use their OS interfaces; access to device reports or configuration commands is a
separate capability that needs its own evidence.
[USB class codes](https://www.usb.org/defined-class-codes) ·
[Android USB Host](https://developer.android.com/develop/connectivity/usb/host) ·
[Apple USB-C accessories](https://support.apple.com/en-us/105099) ·
[Android RFCOMM](https://developer.android.com/develop/connectivity/bluetooth/connect-bluetooth-devices) ·
[Apple External Accessory](https://developer.apple.com/documentation/externalaccessory)

### 5.2 Protocol and device profile

Each protocol binding declares the required link or service, the device identity
that the driver can verify, supported operations, and how to observe their effect.

| Adapter | Link and configured target | Capability and verification |
| --- | --- | --- |
| Modbus RTU | Serial settings and station address on the selected UART/RS-485 connection. | Decode CRC-checked registers, apply the vendor map, and read back a documented change. |
| Modbus TCP | Reachable IP endpoint and Unit Identifier over Wi-Fi, Ethernet, or a supported USB network route. | Reuse the register map where applicable. Apply the [TCP framing and reconciliation contract](#33-modbus-tcp-over-a-local-network). |
| BACnet | A reachable BACnet/IP UDP endpoint and device instance. MS/TP uses a documented BACnet router or a supported local bus driver; BACnet/SC binds its hub and certificate configuration separately. | Bind device, object, property, type, and units. Read the point and verify a documented `WriteProperty` result against the effective value and command priority where applicable. Test configured unicast separately from broadcast or routed discovery. |
| MQTT | Authorized broker endpoint, identity, device and topic mapping, and payload schema. The owning phone, PC, or Edge can connect to that broker when reachable. | Subscribe and normalize reported state. Bind a supported command to the device's command topic and expected state. A QoS 1 or 2 acknowledgment from the broker does not confirm execution on the device. Verify with a matching device report or readback newer than dispatch. |
| CoAP | Reachable resource server, resource URI, supported methods and content formats, and the endpoint's security profile. | Read and decode one known resource; register supported updates with a fresh verification read. Where the resource supports Observe, project the latest state and refresh it after subscription loss or expiry. |
| Linux, PC, or Android development | Authenticated SSH or WinRM over IP, or target-authorized ADB over USB or a supported network route. | Match host or target identity and verify the intended result, such as package identity or service health, in the same task. |
| Home and building devices | Home Assistant or a vendor controller API; a supported Matter controller or Zigbee coordinator/bridge where selected. | Bind device, endpoint or entity to capabilities. Treat each controller/radio path as its own placement and confirm resulting state from the selected device or controller. |
| CAN and OBD diagnostics | Captured bus channel and a documented frame, vehicle diagnostic, or vendor profile. | Record acquisition provenance. Validate decoded observations and supported diagnostic results against the selected device, not a generic bus connection. |

BACnet/IP discovery over broadcast and other UDP multicast or broadcast discovery
features have separate OS and network requirements. In particular, iOS requires its
multicast entitlement for UDP broadcasts and multicasts. Test a configured reachable
endpoint independently of discovery and require the site's routed discovery path
when crossing subnets. MQTT retained state and CoAP Observe notifications carry
source and freshness into [D17](plans/ling-device-support-platform-implementation-plan.md#d17-event-and-telemetry-plane).
CoAP Observe orders notifications but can skip intermediate resource states. Treat
an expired observation or broken subscription as a loss of freshness and obtain a
fresh resource read or re-register the observation.
[Apple local network privacy](https://developer.apple.com/documentation/technotes/tn3179-understanding-local-network-privacy)

[open62541](https://github.com/open62541/open62541), [XKNX](https://github.com/XKNX/xknx),
and [CANopenNode](https://github.com/CANopenNode/CANopenNode) are references for
OPC UA, KNX, and CANopen adapters when a selected device requires them.
[Zigbee2MQTT](https://github.com/Koenkk/zigbee2mqtt) illustrates an existing bridge
that maps a coordinator's device model to MQTT topics.

### 5.3 Evidence per connection and protocol

For each supported combination, record the owner and app build, platform version,
device and firmware, interface or network path, driver, codec and profile revisions,
operation and verification, and a link to the run. Mark fixture, simulated target,
and physical evidence separately in the implementation ledger. Exercise a supported
read or import, any documented setting change with readback, and recovery after
denied access, detach, route loss, or app resume as applicable. An uncertain write
stays in the owner's journal until observation can reconcile it. On Mobile, test
the same local workflow with the PC unavailable. If the path uses a broker, router,
or bridge, record that dependency and distinguish its failure from loss of the PC.

For USB HID keyboard mode, verify a known barcode reaches the selected app input.
If the adapter also exposes device reports, verify one documented report separately.
For USB storage, import a known artifact through the OS and verify its digest.
For USB Ethernet, repeat a known network operation over the wired route and verify
that detach invalidates that connection.
