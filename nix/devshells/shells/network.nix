{ pkgs }:

pkgs.mkShell {
  packages = with pkgs; [
    nmap
    mtr
    iperf3
    dig
    tcpdump
    socat
    netcat
    whois
  ];
}
