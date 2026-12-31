// Provision an account annotation database once, with the web service stopped.
package main

import (
	"log"

	"openbadminton/backend/internal/records"
)

func main() {
	if err := records.InitAccountAnnotations(); err != nil {
		log.Fatal("annotation provisioning failed; check OB_ACCOUNT_ANNOTATION_DB and the empty private directory")
	}
}
