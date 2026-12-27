#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
[[ "$WSL_DISTRO_NAME" = HPC-Lab || "$WSL_DISTRO_NAME" = HPC-Lab-ReleaseTest ]]
conf=/etc/hpc-monitor
data=/var/lib/hpc-monitor
getent group hpcmon >/dev/null || groupadd --system hpcmon
id hpcmon >/dev/null 2>&1 || useradd -r -g hpcmon -d "$data" -s /usr/sbin/nologin hpcmon
usermod -aG hpcmon trainee
install -d -m755 "$conf" "$data" /usr/local/lib/hpc-monitor
install -d -o hpcmon -g hpcmon -m700 "$data"/{prometheus,alertmanager,grafana,grafana/plugins,grafana/logs}
install -m 644 prometheus.yml alertmanager.yml rules.yml "$conf"
cp -R grafana "$conf/"
install -d -m755 "$conf"/grafana/provisioning/{plugins,alerting,notifiers,access-control}
find "$conf/grafana" -type f -exec chmod 644 {} +
find "$conf/grafana" -type d -exec chmod 755 {} +
for path in "$data"/grafana/{app,initial}.key "$conf"/hook.token;do
 if [ ! -s "$path" ];then
   (umask 077; python3 -I -c "import secrets;print(secrets.token_hex(32))" > "$path")
 fi
done
chown hpcmon:hpcmon "$data"/grafana/*.key
chmod 600 "$data"/grafana/*.key
chown root:hpcmon "$conf"/hook.token
chmod 640 "$conf"/hook.token
install -m755 *.py /usr/local/lib/hpc-monitor/
ln -sfn /usr/local/lib/hpc-monitor/cli.py /usr/local/bin/lab-monitor
for cmd in prometheus/promtool alertmanager/amtool;do
 ln -sfn /opt/hpc-monitor/$cmd /usr/local/bin/"${cmd#*/}"
done
/usr/local/bin/promtool check config "$conf/prometheus.yml"
/usr/local/bin/amtool check-config "$conf/alertmanager.yml"
echo MONITOR_CONFIG_OK
