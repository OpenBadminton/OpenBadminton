// Provision a fresh web session store once on a private persistent volume.
package main

import (
	"log"
	"openbadminton/backend/internal/records"
)

func main() {
	if err := records.InitAccountSessions(); err != nil {
		log.Fatal("session provisioning failed; check configuration, permissions and existing files")
	}
}
