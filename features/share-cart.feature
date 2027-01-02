Feature: Share a cart as a link
  As a player planning a shopping run with friends
  I want to send my cart as a link and open one I received
  So that we all shop the same trades, and nothing changes until I confirm

  @share
  Scenario: Sharing a cart copies a link
    Given the browser has no system share sheet but can use the clipboard
    And the app is loaded with mock shop data
    And I add a trade to the cart
    When I open the cart dialog
    And I click the share button
    Then I should see the message "Link copied"
    And the clipboard should hold a link to the "Emerald for Diamond" trade

  @share
  Scenario: Sharing uses the system share sheet when available
    Given the browser has a system share sheet that records what it is given
    And the app is loaded with mock shop data
    And I add a trade to the cart
    When I open the cart dialog
    And I click the share button
    Then the share sheet should have been given a link to the "Emerald for Diamond" trade

  # A phone is where the share sheet is: the button and the import dialog's choices take a finger
  @share @touch
  Scenario: On a phone a tap hands the cart to the share sheet, and a tap imports a cart link
    Given the browser has a system share sheet that records what it is given
    And the app is loaded with mock shop data
    And I add a trade to the cart
    When I tap the cart button
    Then the share button should be at least 44 pixels tall
    When I tap the share button
    Then the share sheet should have been given a link to the "Emerald for Diamond" trade
    When I open a link to 3 of the "Diamond sword" trade
    Then the import dialog's buttons should be at least 44 pixels tall
    When I tap "Add to cart" in the import dialog
    Then the cart should hold 3 of the "Diamond sword" trade
    And the cart should hold 1 of the "Emerald for Diamond" trade

  @share
  Scenario: The share button is hidden while the cart is empty
    Given the app is loaded with mock shop data
    When I open the cart dialog
    Then the share button should be hidden

  # The browser may refuse the clipboard (no permission, a page that is not
  # secure, Safari once a share sheet was tried): the link is never lost
  @share @copy @keyboard @error
  Scenario: A cart link the browser won't copy shows selected, to copy by hand
    Given the app is loaded with mock shop data
    And the browser refuses to copy
    And I add a trade to the cart
    When I open the cart dialog
    And I click the share button
    Then the copy dialog should show a link to a cart of 1 trade, selected
    When I press "Escape"
    Then the copy dialog should be closed
    And the cart's Share button should have the focus

  @share @copy @error
  Scenario: The copy dialog's Copy button tries the clipboard again
    Given the app is loaded with mock shop data
    And the browser refuses to copy
    And I add a trade to the cart
    When I open the cart dialog
    And I click the share button
    Then the copy dialog should show a link to a cart of 1 trade, selected
    When the browser lets the page copy again
    And I choose Copy in the copy dialog
    Then I should see the message "Link copied"
    And the copy dialog should be closed
    And the clipboard should hold what the copy dialog showed
    And the cart's Share button should have the focus

  @share @error
  Scenario: A cart link can be opened again when its code could not be loaded
    Given the app is loaded with mock shop data
    And the code for opening cart links cannot be loaded
    When I open a link to 2 of the "Emerald for Diamond" trade
    Then I should see the message "Could not open the cart link"
    When the code for opening cart links can be loaded again
    And I choose "Retry" in the message
    Then the import dialog should list 1 trade
    And the address should have no cart fragment

  @share
  Scenario: Opening a cart link into an empty cart
    Given the app is loaded with mock shop data
    When I open a link to 2 of the "Emerald for Diamond" trade
    Then the import dialog should list 1 trade
    And the import dialog should offer "Cancel" and "Import"
    When I choose "Import" in the import dialog
    Then the cart dialog should be open
    And the cart should hold 2 of the "Emerald for Diamond" trade
    And the address should have no cart fragment

  @share
  Scenario: Opening a cart link asks before replacing my cart
    Given the app is loaded with mock shop data
    And I add a trade to the cart
    When I open a link to 3 of the "Diamond sword" trade
    Then the import dialog should offer "Cancel", "Add to cart" and "Replace cart (1)"
    And the cart badge should show 1
    When I choose "Replace cart (1)" in the import dialog
    Then the cart should hold 3 of the "Diamond sword" trade
    And the cart should not hold the "Emerald for Diamond" trade

  @share
  Scenario: Adding a shared cart to my cart
    Given the app is loaded with mock shop data
    And I add a trade to the cart
    When I open a link to 3 of the "Diamond sword" trade
    And I choose "Add to cart" in the import dialog
    Then the cart should hold 3 of the "Diamond sword" trade
    And the cart should hold 1 of the "Emerald for Diamond" trade

  @share
  Scenario: Cancelling leaves my cart alone
    Given the app is loaded with mock shop data
    And I add a trade to the cart
    When I open a link to 3 of the "Diamond sword" trade
    And I choose "Cancel" in the import dialog
    Then the cart badge should show 1
    And the cart should not hold the "Diamond sword" trade

  @share
  Scenario: Shared trades whose price changed or that are gone are listed
    Given the app is loaded with mock shop data
    When I open a link to the "Emerald for Diamond" trade at an old price and a trade that no longer exists
    Then the import dialog should list a changed price for "Emerald"
    And the import dialog should list a trade that is no longer available
    When I choose "Import" in the import dialog
    Then the cart should hold 1 of the "Emerald for Diamond" trade

  @share
  Scenario: A link pasted into the open page is handled the same way
    Given the app is loaded with mock shop data
    When I paste a link to 2 of the "Emerald for Diamond" trade into the open page
    Then the import dialog should list 1 trade
    And the address should have no cart fragment

  @share
  Scenario: Back after importing does not import again
    Given the app is loaded with mock shop data
    When I open a link to 2 of the "Emerald for Diamond" trade
    And I choose "Import" in the import dialog
    And I close the cart dialog
    And I search for "diamond" in the want field
    And I go back to the page before the search
    Then the import dialog should be closed
    And the address should have no cart fragment
    And the cart badge should show 2

  @share @error
  Scenario: An invalid cart link leaves my cart alone
    Given the app is loaded with mock shop data
    And I add a trade to the cart
    When I open a link with an invalid cart
    Then I should see the message "This cart link is invalid or too long"
    And the import dialog should be closed
    And the cart badge should show 1
    And the address should have no cart fragment
