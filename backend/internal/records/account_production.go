//go:build !accounttest

package records

import (
	"errors"
	"net/http"
)

func localAccountHandler(*accountService, string) (http.Handler, error) {
	return nil, errors.New("local account mode unavailable in this build")
}
