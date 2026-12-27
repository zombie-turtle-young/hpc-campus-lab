#!/bin/bash
# Start in the isolated control node as uid 0. Keys and database remain inside WSL.
set -euo pipefail
export TZ=UTC PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
[[ $(hostname) == control && -f /etc/hpc-lab/rates.json ]] || exit 1
log=/var/log/hpc-lab
install -d -m 755 -o mysql -g mysql /run/mysqld
install -d -m 755 -o slurm -g slurm /run/hpc-dbd
if ! mariadb-admin --protocol=socket ping --silent >/dev/null 2>&1;then
    if [[ ! -d /var/lib/mysql/mysql ]];then
      mariadb-install-db --user=mysql --datadir=/var/lib/mysql --skip-test-db --auth-root-authentication-method=socket
    fi
    /usr/sbin/mariadbd --user=mysql --skip-networking --skip-name-resolve --skip-log-bin --innodb-buffer-pool-size=128M --innodb-lock-wait-timeout=900 --socket=/run/mysqld/mysqld.sock --pid-file=/run/mysqld/hpc.pid >>"$log/mariadb.log" 2>&1 </dev/null &
    for n in {1..120};do
      if mariadb-admin --protocol=socket ping --silent >/dev/null 2>&1;then break;fi
      sleep .25
    done
fi
mariadb --protocol=socket --batch <<'SQL'
CREATE DATABASE IF NOT EXISTS slurm_acct_db CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER IF NOT EXISTS 'slurm'@'localhost' IDENTIFIED VIA unix_socket;
GRANT ALL PRIVILEGES ON slurm_acct_db.* TO 'slurm'@'localhost';
SELECT VERSION(), @@skip_networking;
SQL
runuser -u slurm -- mariadb --protocol=socket -u slurm slurm_acct_db -N -e 'SELECT CURRENT_USER()'
/usr/bin/setpriv --reuid=slurm --regid=slurm --init-groups /usr/sbin/slurmdbd -D >>"$log/dbd-stdout.log" 2>&1 </dev/null &
dbpid=$!
for n in {1..90};do
  if ! kill -0 "$dbpid" 2>/dev/null;then tail -15 "$log/dbd-stdout.log";exit 1;fi
  if ss -Htlpn | grep -q ':16820 '; then break;fi
  sleep .25
done
if ! timeout 15 sacctmgr -nP show cluster format=Cluster |grep -Fxq hpc-lab;then
  sacctmgr -i add cluster hpc-lab
fi
# The first run seeds the teaching site. Future cold starts retain staff changes.
if [[ ! -e /var/lib/hpc-lab/ledger-seeded ]];then
 for spec in 'brain 2' 'signal 1'; do
  read -r a cap <<<"$spec"
  if ! sacctmgr -nP show qos where Name="${a}q" format=Name |grep -Fxq "${a}q";then
    sacctmgr -i add qos "${a}q" MaxTRESPerJob=cpu="$cap" MaxWall=00:05:00 Flags=DenyOnLimit
  fi
 done
 sacctmgr -i modify account where Name=root Cluster=hpc-lab set QOS+=brainq,signalq
 if ! sacctmgr -nP show account format=Account |grep -Fxq training;then
   sacctmgr -i add account training Cluster=hpc-lab Description=Training Organization=Teaching
 fi
 if ! sacctmgr -nP show user format=User |grep -Fxq trainee;then
   sacctmgr -i add user trainee Account=training Cluster=hpc-lab DefaultAccount=training
 fi
 sacctmgr -i modify account where name=training cluster=hpc-lab set QOS=normal DefaultQOS=normal
 for spec in 'brain 2' 'signal 1'; do
   read -r a cap <<<"$spec"
   if ! sacctmgr -nP show account format=Account |grep -Fxq "$a";then
     sacctmgr -i add account "$a" Cluster=hpc-lab Description="$a" Organization=HPC-Lab
   fi
   sacctmgr -i modify account where name="$a" cluster=hpc-lab set GrpTRES=cpu="$cap" QOS="${a}q" DefaultQOS="${a}q"
   for i in 01 02;do
     u="$a$i"
     if ! sacctmgr -nP show user format=User |grep -Fxq "$u";then
       sacctmgr -i add user "$u" Account="$a" Cluster=hpc-lab DefaultAccount="$a"
     fi
   done
 done
 sacctmgr -i add coordinator names=trainee accounts=brain,signal,training
 for u in brain01 brain02 signal01 signal02 trainee;do
   sacctmgr -nP show assoc where cluster=hpc-lab user="$u" format=User |grep -Fxq "$u"
 done
 touch /var/lib/hpc-lab/ledger-seeded
fi
sacctmgr -nP show assoc format=account,user,grptres,qos,defaultqos
echo DBD_READY
